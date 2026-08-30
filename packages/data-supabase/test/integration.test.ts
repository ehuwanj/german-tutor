import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "kysely";
import {
  CommandIdempotencyService,
  createDatabase,
  createRepositories,
  LearningCommitService,
  OwnershipError,
  type LearningCommitStage,
  type ValidatedLearningCommit,
} from "../src/index.js";

const databaseUrl = process.env.STEP5_DATABASE_URL;
const dbDescribe = databaseUrl ? describe : describe.skip;

dbDescribe("Step 5 PostgreSQL integration", () => {
  const userId = "00000000-0000-4000-8000-000000000051";
  const otherUserId = "00000000-0000-4000-8000-000000000052";
  const scenarioId = "10000000-0000-4000-8000-000000000051";
  const sessionId = "20000000-0000-4000-8000-000000000051";
  const skillId = "30000000-0000-4000-8000-000000000051";
  const vocabularyId = "40000000-0000-4000-8000-000000000051";
  const db = createDatabase({
    connectionString: databaseUrl!,
    maxConnections: 2,
  });

  const input: ValidatedLearningCommit = {
    userId,
    scenarioSessionId: sessionId,
    analysisVersion: "p1:1:1",
    promptKey: "session-analysis",
    promptVersion: "p1",
    modelId: "fake",
    outputSchemaVersion: 1,
    learningRulesVersion: 1,
    taskSuccess: "partial",
    comprehensibility: "mostly_clear",
    audioQualityObserved: "ok",
    overallConfidence: 0.9,
    occurrences: [
      {
        skillId,
        category: "word_order.subordinate_verb_final",
        normalizedKey: "word_order.subordinate_verb_final|skill|weil",
        originalText: "weil ich gehe",
        correctedText: "weil ich gehe",
        confidence: 0.9,
        blockedCommunication: false,
      },
    ],
    evidence: [
      {
        errorOccurrenceIndex: 0,
        skillId,
        vocabularyItemId: vocabularyId,
        kind: "spoken_error",
        rawWeight: -0.8,
        effectiveWeight: -0.72,
        modality: "speech",
        confidence: 0.9,
        independent: true,
        metadata: { occurredOn: "2026-08-12" },
      },
    ],
    feedback: [
      {
        rank: 1,
        category: "word_order.subordinate_verb_final",
        title: "语序",
        communicationImpact: "hindered",
        occurrenceIndex: 0,
      },
    ],
    reviewItems: [
      {
        sourceType: "skill",
        sourceId: skillId,
        reviewType: "mini_roleplay",
        skillId,
        payload: {},
        intervalIndex: 1,
        dueAt: "2026-08-13T12:00:00.000Z",
      },
    ],
  };

  beforeAll(async () => {
    await sql`insert into auth.users (id) values (${userId}::uuid), (${otherUserId}::uuid) on conflict do nothing`.execute(
      db,
    );
    await db
      .insertInto("scenario_definitions")
      .values({
        id: scenarioId,
        scenario_key: "test.step5",
        version: 1,
        schema_version: 1,
        content_hash: "step5",
        title_de: "Test",
        localized_titles: { "de-DE": "Test" },
        domain: "work",
        cefr_min: "B1",
        cefr_max: "B2",
        estimated_minutes: 5,
        learner_role: "learner",
        tutor_role: "tutor",
        setting: "test",
        objectives: [],
        success_criteria: [],
        min_meaningful_spoken_turns: 3,
        max_duration_seconds: 300,
        required_objective_keys: [],
        target_skill_ids: [],
        target_vocabulary_item_ids: [],
        feedback_focus_skill_ids: [],
        allowed_hints: {},
        difficulty_controls: {},
        opening_de: "Hallo",
        is_active: true,
      })
      .onConflict((oc) => oc.columns(["scenario_key", "version"]).doNothing())
      .execute();
    await sql`insert into skill_definitions (id, key, category, name_de, localized_names) values (${skillId}::uuid, 'test.step5.skill', 'grammar', 'Test', '{"de-DE":"Test"}'::jsonb) on conflict do nothing`.execute(
      db,
    );
    await sql`insert into vocabulary_items (id, key, lemma, normalized_key) values (${vocabularyId}::uuid, 'test.step5.vocabulary', 'weil', 'weil') on conflict do nothing`.execute(
      db,
    );
  });

  afterAll(async () => {
    await sql`delete from auth.users where id in (${userId}::uuid, ${otherUserId}::uuid)`.execute(
      db,
    );
    await db
      .deleteFrom("scenario_definitions")
      .where("id", "=", scenarioId)
      .execute();
    await sql`delete from skill_definitions where id = ${skillId}::uuid`.execute(
      db,
    );
    await sql`delete from vocabulary_items where id = ${vocabularyId}::uuid`.execute(
      db,
    );
    await db.destroy();
  });

  async function resetSession(): Promise<void> {
    await db
      .deleteFrom("scenario_sessions")
      .where("id", "=", sessionId)
      .execute();
    await db
      .insertInto("scenario_sessions")
      .values({
        id: sessionId,
        user_id: userId,
        scenario_definition_id: scenarioId,
        scenario_version: 1,
        state: "analysis_pending",
        difficulty_mode: "standard",
        task_success: "unknown",
        learning_rules_version: 1,
      })
      .execute();
  }

  it.each<LearningCommitStage>([
    "analysis",
    "occurrences",
    "evidence",
    "feedback",
    "reviews",
    "learner_state",
    "session",
  ])("rolls back after %s", async (stage) => {
    await resetSession();
    const service = new LearningCommitService(db, {
      afterStage: (current) => {
        if (current === stage) throw new Error(`fault:${stage}`);
      },
    });
    await expect(service.commit(input)).rejects.toThrow(`fault:${stage}`);
    expect(
      await db
        .selectFrom("session_analyses")
        .select(({ fn }) => fn.countAll<number>().as("count"))
        .where("scenario_session_id", "=", sessionId)
        .executeTakeFirstOrThrow(),
    ).toMatchObject({ count: "0" });
    expect(
      (
        await db
          .selectFrom("scenario_sessions")
          .select("state")
          .where("id", "=", sessionId)
          .executeTakeFirstOrThrow()
      ).state,
    ).toBe("analysis_pending");
  });

  it("deduplicates concurrent analysis delivery", async () => {
    await resetSession();
    const results = await Promise.all([
      new LearningCommitService(db).commit(input),
      new LearningCommitService(db).commit(input),
    ]);
    expect(results.filter((result) => result.applied)).toHaveLength(1);
    expect(new Set(results.map((result) => result.analysisId)).size).toBe(1);
    const evidence = await db
      .selectFrom("learning_evidence")
      .select(({ fn }) => fn.countAll<number>().as("count"))
      .where("scenario_session_id", "=", sessionId)
      .executeTakeFirstOrThrow();
    expect(Number(evidence.count)).toBe(1);
  });

  it("replays a dispute into every derived learner-state projection", async () => {
    const feedback = await db
      .selectFrom("feedback_items")
      .select("id")
      .where("scenario_session_id", "=", sessionId)
      .where("user_id", "=", userId)
      .executeTakeFirstOrThrow();
    await new LearningCommitService(db).disputeFeedback(
      userId,
      feedback.id as string,
    );
    const skill = await db
      .selectFrom("skill_states")
      .selectAll()
      .where("user_id", "=", userId)
      .where("skill_id", "=", skillId)
      .executeTakeFirstOrThrow();
    const vocabulary = await db
      .selectFrom("vocabulary_states")
      .selectAll()
      .where("user_id", "=", userId)
      .where("vocabulary_item_id", "=", vocabularyId)
      .executeTakeFirstOrThrow();
    const pattern = await db
      .selectFrom("error_patterns")
      .selectAll()
      .where("user_id", "=", userId)
      .executeTakeFirstOrThrow();
    expect(skill).toMatchObject({
      mastery: 0.45,
      estimate_confidence: 0.2,
      evidence_count: 0,
    });
    expect(vocabulary).toMatchObject({
      stage: "unknown",
      spoken_failure_count: 0,
    });
    expect(pattern).toMatchObject({ status: "candidate", suppressed: true });
    const audit = await db
      .selectFrom("learner_state_mutations")
      .select(({ fn }) => fn.countAll<number>().as("count"))
      .where("user_id", "=", userId)
      .where("cause", "=", "dispute")
      .executeTakeFirstOrThrow();
    expect(Number(audit.count)).toBeGreaterThanOrEqual(3);
  });

  it("requires the owner on repository reads", async () => {
    const sessions = createRepositories(db).sessions;
    await expect(
      sessions.requireById({ userId: otherUserId }, sessionId),
    ).rejects.toBeInstanceOf(OwnershipError);
    expect(await sessions.requireById({ userId }, sessionId)).toMatchObject({
      id: sessionId,
      user_id: userId,
    });
  });

  it("serializes concurrent duplicate commands", async () => {
    const service = new CommandIdempotencyService(db);
    let executions = 0;
    const command = () =>
      service.execute(
        {
          userId,
          key: "step5-command",
          endpoint: "/test",
          fingerprint: "same",
        },
        async () => ({ status: 200, body: { executions: ++executions } }),
      );
    const results = await Promise.all([command(), command()]);
    expect(executions).toBe(1);
    expect(results.map((row) => row.replayed).sort()).toEqual([false, true]);
  });

  it("recovers queued work with a one-connection pool", async () => {
    const small = createDatabase({
      connectionString: databaseUrl!,
      maxConnections: 1,
      connectionTimeoutMs: 2_000,
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const holding = small.transaction().execute(async (trx) => {
      await sql`select 1`.execute(trx);
      await gate;
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const queued = sql`select 42 as value`.execute(small);
    release();
    await holding;
    expect((await queued).rows[0]).toMatchObject({ value: 42 });
    await small.destroy();
  });
});
