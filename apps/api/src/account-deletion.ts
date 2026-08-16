import { randomUUID } from "node:crypto";
import { sql, type Kysely } from "kysely";
import type { StoragePort } from "@ai-tutor/application";
import type { Database } from "@ai-tutor/data-supabase";

export interface IdentityDeletionPort {
  blockAndRevoke(userId: string): Promise<void>;
  deleteIdentity(userId: string): Promise<void>;
}

/** Idempotent account erasure coordinator; billing retention remains separate. */
export class AccountDeletionService {
  constructor(
    private readonly db: Kysely<Database>,
    private readonly storage: StoragePort,
    private readonly identity: IdentityDeletionPort,
  ) {}

  async execute(userId: string, requestId: string, now: string): Promise<void> {
    const complete =
      await sql`select 1 from deletion_audit where request_id=${requestId}::uuid and event_kind='completed'`.execute(
        this.db,
      );
    if (complete.rows.length > 0) return;
    await this.identity.blockAndRevoke(userId);
    await sql`insert into deletion_audit (id,request_id,subject_user_id,request_kind,event_kind,recorded_at) values (${randomUUID()}::uuid,${requestId}::uuid,${userId}::uuid,'account_deletion','in_progress',${now}::timestamptz) on conflict (request_id,event_kind) do nothing`.execute(
      this.db,
    );
    const assets = await sql<{
      id: string;
      bucket: string;
      object_key: string;
    }>`select id,bucket,object_key from audio_assets where user_id=${userId}::uuid and lifecycle_state <> 'deleted'`.execute(
      this.db,
    );
    for (const asset of assets.rows)
      await this.storage.deleteObject({
        userId,
        objectKey: `${asset.bucket}/${asset.object_key}`,
        idempotencyKey: `${requestId}:${asset.id}`,
      });
    const counts = await sql<Record<string, string>>`
      select
        (select count(*)::text from messages where user_id=${userId}::uuid) messages,
        (select count(*)::text from learning_evidence where user_id=${userId}::uuid) learning_evidence,
        (select count(*)::text from audio_assets where user_id=${userId}::uuid) audio_assets,
        (select count(*)::text from push_tokens where user_id=${userId}::uuid) push_tokens
    `.execute(this.db);
    // The deletion worker role owns this operation. Foreign-key cascades remove
    // all user-owned learning/history rows; the audit has no user FK by design.
    await this.identity.deleteIdentity(userId);
    await sql`insert into deletion_audit (id,request_id,subject_user_id,request_kind,event_kind,recorded_at,category_counts) values (${randomUUID()}::uuid,${requestId}::uuid,${userId}::uuid,'account_deletion','completed',${now}::timestamptz,${JSON.stringify(counts.rows[0] ?? {})}::jsonb) on conflict (request_id,event_kind) do nothing`.execute(
      this.db,
    );
  }
}
