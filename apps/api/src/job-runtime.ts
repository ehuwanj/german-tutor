import { createHash, randomUUID } from "node:crypto";
import { sql, type Kysely } from "kysely";
import type { StoragePort, TaskPort } from "@ai-tutor/application";
import type { Database } from "@ai-tutor/data-supabase";
import {
  shouldScheduleNotification,
  type NotificationPreference,
  type PushPort,
} from "./notifications.js";

export const SCHEDULED_SWEEPS = [
  "analysis-recovery",
  "daily-missions",
  "notifications",
  "audio-deletion",
  "transcript-retention",
  "snapshots-decay",
  "quarantine-purge",
  "cost-reconciliation",
] as const;

export type ScheduledSweep = (typeof SCHEDULED_SWEEPS)[number];

export interface MissionPlanner {
  ensure(
    userId: string,
    localDate: string,
  ): Promise<{ id: string; missionType: string }>;
}

export class FakeStoragePort implements StoragePort {
  readonly deleted: string[] = [];
  failuresRemaining = 0;
  async createUploadUrl(): Promise<string> {
    return "https://storage.invalid/upload";
  }
  async deleteObject(input: { objectKey: string }): Promise<void> {
    if (this.failuresRemaining-- > 0) throw new Error("storage_unavailable");
    this.deleted.push(input.objectKey);
  }
}

/** Database-backed scheduler and task handlers. Sweep calls are bounded. */
export class JobRuntime {
  constructor(
    private readonly db: Kysely<Database>,
    private readonly tasks: TaskPort,
    private readonly storage: StoragePort,
    private readonly push: PushPort,
    private readonly missions: MissionPlanner,
  ) {}

  async runSweep(kind: ScheduledSweep, now: string): Promise<number> {
    switch (kind) {
      case "analysis-recovery":
        return this.enqueueRows(
          await sql<{
            id: string;
            user_id: string;
          }>`select id,user_id from scenario_sessions where state in ('analysis_pending','analysis_failed') and updated_at < ${now}::timestamptz - interval '5 minutes' order by updated_at limit 100`.execute(
            this.db,
          ),
          "session-analysis",
          (row) => ({
            userId: row.user_id,
            scenarioSessionId: row.id,
            analysisVersion: "v1",
          }),
          (row) => `${row.id}:v1`,
        );
      case "audio-deletion":
        return this.enqueueRows(
          await sql<{
            id: string;
          }>`select id from audio_assets where deletion_due_at <= ${now}::timestamptz and lifecycle_state in ('active','deletion_pending','deletion_failed') and deletion_attempts < 3 order by deletion_due_at limit 100`.execute(
            this.db,
          ),
          "audio-deletion",
          (row) => ({ audioAssetId: row.id }),
          (row) => row.id,
        );
      case "notifications":
        return this.enqueueNotifications(now);
      case "daily-missions":
        return this.enqueueProfiles("daily-mission-plan", now);
      case "transcript-retention":
      case "snapshots-decay":
      case "quarantine-purge":
      case "cost-reconciliation":
        await this.tasks.enqueue({
          name: kind,
          payload: { cutoff: now },
          idempotencyKey: now.slice(0, 10),
        });
        return 1;
    }
  }

  async executeTracked(
    taskName: string,
    idempotencyKey: string,
    attempt: number,
    work: () => Promise<void>,
    now = new Date().toISOString(),
  ): Promise<"succeeded" | "already_succeeded"> {
    const previous = await sql<{
      status: string;
    }>`select status from job_executions where task_name=${taskName} and idempotency_key=${idempotencyKey} and status='succeeded' limit 1`.execute(
      this.db,
    );
    if (previous.rows.length > 0) return "already_succeeded";
    await sql`insert into job_executions (task_name,idempotency_key,attempt,status,started_at) values (${taskName},${idempotencyKey},${attempt},'running',${now}::timestamptz) on conflict (task_name,idempotency_key,attempt) do update set status='running',started_at=${now}::timestamptz,finished_at=null,error_code=null`.execute(
      this.db,
    );
    try {
      await work();
      await sql`update job_executions set status='succeeded',finished_at=now() where task_name=${taskName} and idempotency_key=${idempotencyKey} and attempt=${attempt}`.execute(
        this.db,
      );
      return "succeeded";
    } catch (error) {
      await sql`update job_executions set status=${attempt >= 3 ? "poisoned" : "retryable_failed"},finished_at=now(),error_code=${safeErrorCode(error)} where task_name=${taskName} and idempotency_key=${idempotencyKey} and attempt=${attempt}`.execute(
        this.db,
      );
      throw error;
    }
  }

  async deleteAudio(audioAssetId: string, now: string): Promise<void> {
    const row = await sql<{
      id: string;
      user_id: string;
      bucket: string;
      object_key: string;
      lifecycle_state: string;
      deletion_attempts: number;
    }>`select id,user_id,bucket,object_key,lifecycle_state,deletion_attempts from audio_assets where id=${audioAssetId}::uuid`.execute(
      this.db,
    );
    const asset = row.rows[0];
    if (!asset || asset.lifecycle_state === "deleted") return;
    const attempt = Number(asset.deletion_attempts) + 1;
    await sql`update audio_assets set lifecycle_state='deletion_pending',deletion_attempts=${attempt},last_deletion_attempt_at=${now}::timestamptz,last_deletion_error=null where id=${asset.id}::uuid`.execute(
      this.db,
    );
    try {
      await this.storage.deleteObject({
        userId: asset.user_id,
        objectKey: `${asset.bucket}/${asset.object_key}`,
        idempotencyKey: asset.id,
      });
      await this.db.transaction().execute(async (trx) => {
        await sql`update audio_assets set lifecycle_state='deleted',deleted_at=${now}::timestamptz,last_deletion_error=null where id=${asset.id}::uuid`.execute(
          trx,
        );
        await sql`insert into deletion_audit (id,request_id,subject_user_id,request_kind,event_kind,recorded_at,category_counts) values (${randomUUID()}::uuid,${stableUuid(`audio:${asset.id}`)}::uuid,${asset.user_id}::uuid,'audio_purge','completed',${now}::timestamptz,'{"audio_assets":1}'::jsonb) on conflict (request_id,event_kind) do nothing`.execute(
          trx,
        );
      });
    } catch (error) {
      const poisoned = attempt >= 3;
      await sql`update audio_assets set lifecycle_state=${poisoned ? "deletion_failed" : "deletion_pending"}::audio_lifecycle_state,last_deletion_error=${safeErrorCode(error)} where id=${asset.id}::uuid`.execute(
        this.db,
      );
      throw error;
    }
  }

  async purgeTranscripts(cutoff: string): Promise<number> {
    const result = await sql<{
      count: string;
    }>`with deleted as (delete from messages where created_at < ${cutoff}::timestamptz - interval '90 days' returning 1) select count(*)::text as count from deleted`.execute(
      this.db,
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  async purgeQuarantine(cutoff: string): Promise<number> {
    const result = await sql<{
      count: string;
    }>`with deleted as (delete from ai_output_quarantine where purge_after <= ${cutoff}::timestamptz returning 1) select count(*)::text as count from deleted`.execute(
      this.db,
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  async sendDailyNotification(
    userId: string,
    localDate: string,
    now: string,
  ): Promise<"sent" | "duplicate" | "no_devices"> {
    const mission = await this.missions.ensure(userId, localDate);
    const inserted = await sql<{ id: string }>`
      insert into notification_sends
        (id,user_id,local_date,kind,daily_mission_id,template_key,template_params,scheduled_for,delivery_status)
      values (${randomUUID()}::uuid,${userId}::uuid,${localDate}::date,'daily_mission',${mission.id}::uuid,
        'daily_mission.respectful',${JSON.stringify({ missionType: mission.missionType })}::jsonb,${now}::timestamptz,'pending')
      on conflict (user_id,local_date) where kind='daily_mission' do nothing returning id
    `.execute(this.db);
    const sendId = inserted.rows[0]?.id;
    if (!sendId) return "duplicate";
    const tokens = await sql<{
      id: string;
      token: string;
    }>`select id,token from push_tokens where user_id=${userId}::uuid and invalidated_at is null and last_seen_at >= ${now}::timestamptz - interval '90 days'`.execute(
      this.db,
    );
    if (tokens.rows.length === 0) {
      await sql`update notification_sends set delivery_status='skipped',failure_reason='no_valid_devices' where id=${sendId}::uuid`.execute(
        this.db,
      );
      return "no_devices";
    }
    const results = await this.push.send(
      tokens.rows.map((row) => ({
        to: row.token,
        title: "Heute kurz Deutsch sprechen",
        body: "Eine kleine passende Übung ist bereit – ohne Rückstand.",
        data: {
          missionId: mission.id,
          deepLink: `germantutor://missions/${mission.id}`,
        },
      })),
    );
    const invalid = new Set(
      results
        .filter((result) => result.status === "invalid")
        .map((result) => result.token),
    );
    for (const token of tokens.rows) {
      if (invalid.has(token.token))
        await sql`update push_tokens set invalidated_at=${now}::timestamptz where id=${token.id}::uuid`.execute(
          this.db,
        );
    }
    const sent = results.some((result) => result.status === "sent");
    await sql`update notification_sends set delivery_status=${sent ? "sent" : "failed"},sent_at=${sent ? now : null}::timestamptz,failure_reason=${sent ? null : "push_delivery_failed"} where id=${sendId}::uuid`.execute(
      this.db,
    );
    if (!sent) throw new Error("push_delivery_failed");
    return "sent";
  }

  private async enqueueNotifications(now: string): Promise<number> {
    const rows = await sql<{
      user_id: string;
      timezone: string;
      window_kind: NotificationPreference["windowKind"];
      custom_local_time: string | null;
      quiet_hours_start: string;
      quiet_hours_end: string;
      daily_notifications_enabled: boolean;
      consecutive_notification_ignores: number;
    }>`select user_id,timezone,window_kind,custom_local_time::text,quiet_hours_start::text,quiet_hours_end::text,daily_notifications_enabled,consecutive_notification_ignores from learner_profiles where daily_notifications_enabled=true and notification_consent_at is not null and window_kind <> 'none' limit 1000`.execute(
      this.db,
    );
    let count = 0;
    for (const row of rows.rows) {
      const selection = shouldScheduleNotification(
        {
          timezone: row.timezone,
          windowKind: row.window_kind,
          ...(row.custom_local_time === null
            ? {}
            : { customLocalTime: row.custom_local_time.slice(0, 5) }),
          quietHoursStart: row.quiet_hours_start.slice(0, 5),
          quietHoursEnd: row.quiet_hours_end.slice(0, 5),
          notificationsEnabled: row.daily_notifications_enabled,
          consecutiveIgnores: row.consecutive_notification_ignores,
        },
        now,
      );
      if (!selection.eligible) continue;
      const sent =
        await sql`select 1 from notification_sends where user_id=${row.user_id}::uuid and local_date=${selection.localDate}::date and kind='daily_mission'`.execute(
          this.db,
        );
      if (sent.rows.length > 0) continue;
      await this.tasks.enqueue({
        name: "notification-send",
        payload: { userId: row.user_id, localDate: selection.localDate },
        idempotencyKey: `${row.user_id}:${selection.localDate}:daily_mission`,
      });
      count++;
    }
    return count;
  }

  private async enqueueProfiles(name: string, now: string): Promise<number> {
    const rows = await sql<{
      user_id: string;
      timezone: string;
    }>`select user_id,timezone from learner_profiles limit 1000`.execute(
      this.db,
    );
    for (const row of rows.rows) {
      const localDate = new Intl.DateTimeFormat("en-CA", {
        timeZone: row.timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(now));
      await this.tasks.enqueue({
        name,
        payload: { userId: row.user_id, localDate },
        idempotencyKey: `${row.user_id}:${localDate}`,
      });
    }
    return rows.rows.length;
  }

  private async enqueueRows<T>(
    rows: { rows: T[] },
    name: string,
    payload: (row: T) => unknown,
    key: (row: T) => string,
  ): Promise<number> {
    for (const row of rows.rows)
      await this.tasks.enqueue({
        name,
        payload: payload(row),
        idempotencyKey: key(row),
      });
    return rows.rows.length;
  }
}

function stableUuid(value: string): string {
  const hex = createHash("sha256").update(value).digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`;
}

function safeErrorCode(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 120) : "unknown";
}
