import { randomUUID } from "node:crypto";
import { sql, type Kysely } from "kysely";
import type { Database } from "@ai-tutor/data-supabase";
import { FakeLifecycleStore, type FakeSession } from "./fake-store.js";

interface SessionRow {
  id: string;
  user_id: string;
  scenario_key: string;
  scenario_version: number;
  state: FakeSession["state"];
  meaningful_spoken_turns: number;
  learning_rules_version: number;
  personalization: {
    appliedCommandIds?: string[];
    retryOutcomeRecorded?: boolean;
  };
}

/** PostgreSQL session persistence with deterministic fake AI providers. */
export class DatabaseLifecycleStore extends FakeLifecycleStore {
  constructor(private readonly db: Kysely<Database>) {
    super();
  }
  override async completeProfile(
    userId: string,
    input: unknown,
  ): Promise<void> {
    const value = input as {
      learnerLanguage: string;
      selfReportedCefr: string;
      correctionMode: string;
      preferredSessionMinutes: number;
      timezone: string;
      windowKind: string;
      customLocalTime?: string;
      goalKeys: string[];
    };
    await sql`insert into learner_profiles (user_id, learner_language, self_reported_cefr, correction_mode, preferred_session_minutes, timezone, window_kind, custom_local_time, age_confirmed_adult) values (${userId}::uuid, ${value.learnerLanguage}, ${value.selfReportedCefr}::cefr_level, ${value.correctionMode}::correction_mode, ${value.preferredSessionMinutes}, ${value.timezone}, ${value.windowKind}, ${value.customLocalTime ?? null}::time, true) on conflict (user_id) do update set learner_language = excluded.learner_language, self_reported_cefr = excluded.self_reported_cefr, correction_mode = excluded.correction_mode, preferred_session_minutes = excluded.preferred_session_minutes, timezone = excluded.timezone, window_kind = excluded.window_kind, custom_local_time = excluded.custom_local_time`.execute(
      this.db,
    );
    await sql`update learning_goals set status='dropped' where user_id=${userId}::uuid and status='active' and not (goal_key = any(${value.goalKeys}))`.execute(
      this.db,
    );
    for (const goal of value.goalKeys)
      await sql`insert into learning_goals (user_id, goal_key, status) values (${userId}::uuid, ${goal}, 'active') on conflict (user_id, goal_key) do update set status='active'`.execute(
        this.db,
      );
  }
  override async getSettings(userId: string) {
    const result = await sql<{
      learner_language: string;
      self_reported_cefr: string;
      goal_key: string | null;
      has_baseline: boolean;
    }>`select p.learner_language, p.self_reported_cefr::text, g.goal_key,
        exists(select 1 from assessments a where a.user_id=p.user_id and a.assessment_type='baseline') as has_baseline
      from learner_profiles p
      left join lateral (
        select goal_key from learning_goals
        where user_id=p.user_id and status='active'
        order by priority desc, created_at asc limit 1
      ) g on true
      where p.user_id=${userId}::uuid`.execute(this.db);
    const row = result.rows[0];
    return row
      ? {
          goal: row.goal_key ?? "daily_life",
          cefr: row.self_reported_cefr,
          learnerLanguage: row.learner_language,
          hasBaseline: row.has_baseline,
        }
      : null;
  }
  override async createSession(
    userId: string,
    scenarioKey: string,
  ): Promise<FakeSession> {
    const found = await sql<{
      id: string;
      version: number;
    }>`select id, version from scenario_definitions where scenario_key = ${scenarioKey} and is_active = true order by version desc limit 1`.execute(
      this.db,
    );
    const definition = found.rows[0];
    if (!definition) throw new Error("not_found");
    const session = await super.createSession(userId, scenarioKey);
    session.scenarioVersion = definition.version;
    await sql`insert into scenario_sessions (id, user_id, scenario_definition_id, scenario_version, state, personalization, learning_rules_version) values (${session.id}::uuid, ${userId}::uuid, ${definition.id}::uuid, ${definition.version}, 'created', '{"appliedCommandIds":[],"retryOutcomeRecorded":false}'::jsonb, 1)`.execute(
      this.db,
    );
    return session;
  }
  override async requireSession(
    userId: string,
    id: string,
  ): Promise<FakeSession> {
    const cached = this.sessions.get(id);
    if (cached?.userId === userId) return cached;
    const found =
      await sql<SessionRow>`select s.id, s.user_id, d.scenario_key, s.scenario_version, s.state, s.meaningful_spoken_turns, s.learning_rules_version, s.personalization from scenario_sessions s join scenario_definitions d on d.id = s.scenario_definition_id where s.id = ${id}::uuid and s.user_id = ${userId}::uuid`.execute(
        this.db,
      );
    const row = found.rows[0];
    if (!row) throw new Error("not_found");
    const session: FakeSession = {
      id: row.id,
      userId: row.user_id,
      scenarioKey: row.scenario_key,
      scenarioVersion: row.scenario_version,
      state: row.state,
      meaningfulSpokenTurns: row.meaningful_spoken_turns,
      learningRulesVersion: row.learning_rules_version,
      appliedCommandIds: row.personalization.appliedCommandIds ?? [],
      retryOutcomeRecorded: row.personalization.retryOutcomeRecorded ?? false,
      messages: [],
      feedbackIds: [],
    };
    this.sessions.set(id, session);
    return session;
  }
  override async command(
    session: FakeSession,
    command: string,
    key: string,
  ): Promise<void> {
    await super.command(session, command, key);
    const terminalAt = ["completed", "abandoned", "failed_technical"].includes(
      session.state,
    )
      ? new Date().toISOString()
      : null;
    await sql`update scenario_sessions set state = ${session.state}::scenario_session_state, meaningful_spoken_turns = ${session.meaningfulSpokenTurns}, personalization = ${JSON.stringify({ appliedCommandIds: session.appliedCommandIds, retryOutcomeRecorded: session.retryOutcomeRecorded })}::jsonb, completed_at = ${terminalAt}::timestamptz where id = ${session.id}::uuid and user_id = ${session.userId}::uuid`.execute(
      this.db,
    );
  }
  override async utterance(
    session: FakeSession,
    body: Parameters<FakeLifecycleStore["utterance"]>[1],
  ) {
    const classified = await super.utterance(session, body);
    const conversationId = randomUUID();
    await sql`insert into conversations (id, user_id, scenario_session_id, kind) values (${conversationId}::uuid, ${session.userId}::uuid, ${session.id}::uuid, 'roleplay')`.execute(
      this.db,
    );
    await sql`insert into messages (id, conversation_id, user_id, role, modality, utterance_class, transcript, content_token_count, speech_ms, asr_confidence, source_trust, sequence_no) values (${classified.messageId}::uuid, ${conversationId}::uuid, ${session.userId}::uuid, 'learner', ${body.modality}::input_modality, ${classified.class}::utterance_class, ${body.transcript}, ${classified.contentTokens}, ${body.speechMs}, ${body.asrConfidence ?? null}, 'client_relayed', 1)`.execute(
      this.db,
    );
    await sql`update scenario_sessions set meaningful_spoken_turns = ${session.meaningfulSpokenTurns}, learner_speaking_seconds = learner_speaking_seconds + ${Math.floor(classified.cappedSpeechMs / 1000)} where id = ${session.id}::uuid and user_id = ${session.userId}::uuid`.execute(
      this.db,
    );
    return classified;
  }
}
