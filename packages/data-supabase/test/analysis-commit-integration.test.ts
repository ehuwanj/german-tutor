/**
 * Proves the Step 9 mapper's output is actually accepted by the Step 5
 * transaction against a real database.
 *
 * The mapper is unit-tested against its own `MappedLearningCommit` shape, which
 * says nothing about whether Postgres will take it. The Step 5 schema-drift bug
 * (`usage_ledger` missing three NOT NULL columns) is exactly the class of failure
 * that only appears when the two halves meet.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "kysely";
import {
  mapAnalysisToLearningCommit,
  rawAnalysisFixture,
} from "@ai-tutor/application";
import { SessionAnalysisSchema } from "@ai-tutor/contracts";
import { createDatabase, LearningCommitService } from "../src/index.js";

const databaseUrl = process.env.STEP5_DATABASE_URL;
const dbDescribe = databaseUrl ? describe : describe.skip;

dbDescribe("Step 9 analysis commit reaches Postgres", () => {
  const userId = "00000000-0000-4000-8000-000000000091";
  const scenarioId = "10000000-0000-4000-8000-000000000091";
  const sessionId = "20000000-0000-4000-8000-000000000091";
  const skillId = "30000000-0000-4000-8000-000000000091";
  const vocabularyId = "40000000-0000-4000-8000-000000000091";

  const db = createDatabase({
    connectionString: databaseUrl!,
    maxConnections: 2,
  });

  const analysis = SessionAnalysisSchema.parse(rawAnalysisFixture("success"));

  const commitInput = () =>
    mapAnalysisToLearningCommit(analysis, {
      userId,
      scenarioSessionId: sessionId,
      analysisVersion: "p1.0:1:1",
      promptKey: "session-analysis",
      promptVersion: "p1.0",
      modelId: "fake-analysis-v1",
      outputSchemaVersion: 1,
      difficultyMode: "standard",
      now: "2026-08-09T09:00:00.000Z",
      skillIdByKey: new Map([
        ["communication.ask_clarification", skillId],
        ["grammar.verb_preposition.interessieren_fuer", skillId],
        ["grammar.case.dative.prepositions", skillId],
        ["domain.housing.viewing", skillId],
      ]),
      vocabularyIdByLemma: new Map([
        ["Wie hoch ist die Warmmiete?", vocabularyId],
      ]),
      messageIdByTurnIndex: new Map(),
    });

  beforeAll(async () => {
    await sql`insert into auth.users (id) values (${userId}::uuid) on conflict do nothing`.execute(
      db,
    );
    await db
      .insertInto("scenario_definitions")
      .values({
        id: scenarioId,
        scenario_key: "test.step9",
        version: 1,
        schema_version: 1,
        content_hash: "step9",
        title_de: "Test",
        localized_titles: { "de-DE": "Test" },
        domain: "housing",
        cefr_min: "B1",
        cefr_max: "B2",
        estimated_minutes: 8,
        learner_role: "learner",
        tutor_role: "tutor",
        setting: "test",
        objectives: [],
        success_criteria: [],
        min_meaningful_spoken_turns: 5,
        max_duration_seconds: 900,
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
    await sql`insert into skill_definitions (id, key, category, name_de, localized_names) values (${skillId}::uuid, 'test.step9.skill', 'grammar', 'Test', '{"de-DE":"Test"}'::jsonb) on conflict do nothing`.execute(
      db,
    );
    await sql`insert into vocabulary_items (id, key, lemma, normalized_key) values (${vocabularyId}::uuid, 'test.step9.vocabulary', 'Warmmiete', 'warmmiete') on conflict do nothing`.execute(
      db,
    );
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
      .onConflict((oc) => oc.column("id").doNothing())
      .execute();
  });

  afterAll(async () => {
    // Delete the learner first: every user-owned row cascades from auth.users, so
    // the definition rows are only unreferenced after that.
    await sql`delete from auth.users where id = ${userId}::uuid`.execute(db);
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

  it("commits the mapped analysis without a schema mismatch", async () => {
    const result = await new LearningCommitService(db).commit(commitInput());
    expect(result.applied).toBe(true);
    expect(result.analysisId).toBeTruthy();
  });

  it("persists occurrences, evidence, and feedback for the learner", async () => {
    const counts = await sql<{ table_name: string; total: string }>`
      select 'occurrences' as table_name, count(*)::text as total
        from error_occurrences where scenario_session_id = ${sessionId}::uuid
      union all
      select 'evidence', count(*)::text
        from learning_evidence where scenario_session_id = ${sessionId}::uuid
      union all
      select 'feedback', count(*)::text
        from feedback_items where scenario_session_id = ${sessionId}::uuid
    `.execute(db);

    const total = (name: string) =>
      Number(counts.rows.find((row) => row.table_name === name)?.total ?? "0");

    expect(total("occurrences")).toBe(analysis.errorOccurrences.length);
    expect(total("evidence")).toBeGreaterThan(0);
    expect(total("feedback")).toBe(analysis.feedbackItems.length);
  });

  it("stamps the learning rules version on persisted evidence", async () => {
    const rows = await db
      .selectFrom("learning_evidence")
      .select(["learning_rules_version"])
      .where("scenario_session_id", "=", sessionId)
      .execute();
    expect(rows.length).toBeGreaterThan(0);
    // Invariant 9 — every derived row must say which rules produced it.
    expect(rows.every((row) => row.learning_rules_version === 1)).toBe(true);
  });

  it("is idempotent when the same analysis version is replayed", async () => {
    const before = await countEvidence();
    const replay = await new LearningCommitService(db).commit(commitInput());
    expect(replay.applied).toBe(false);
    expect(await countEvidence()).toBe(before);
  });

  it("stores retry evidence idempotently without incrementing roleplay turns", async () => {
    const service = new LearningCommitService(db);
    const beforeTurns = await sql<{
      total: number;
    }>`select meaningful_spoken_turns as total from scenario_sessions where id = ${sessionId}::uuid`.execute(
      db,
    );
    const retry = {
      attemptId: "retry-attempt-step9",
      userId,
      scenarioSessionId: sessionId,
      skillId,
      kind: "spoken_unassisted_success",
      hintLevel: 0,
      rawWeight: 1,
      effectiveWeight: 0.9,
      modality: "speech" as const,
      confidence: 0.9,
      independent: true,
      learningRulesVersion: 1,
    };
    expect(await service.commitRetryEvidence(retry)).toEqual({ applied: true });
    expect(await service.commitRetryEvidence(retry)).toEqual({
      applied: false,
    });
    const afterTurns = await sql<{
      total: number;
    }>`select meaningful_spoken_turns as total from scenario_sessions where id = ${sessionId}::uuid`.execute(
      db,
    );
    expect(afterTurns.rows[0]?.total).toBe(beforeTurns.rows[0]?.total);
    const rows = await sql<{
      total: string;
    }>`select count(*)::text as total from learning_evidence where scenario_session_id = ${sessionId}::uuid and metadata ->> 'retryAttemptId' = 'retry-attempt-step9'`.execute(
      db,
    );
    expect(Number(rows.rows[0]?.total)).toBe(1);
  });

  async function countEvidence(): Promise<number> {
    const rows = await sql<{ total: string }>`
      select count(*)::text as total from learning_evidence
      where scenario_session_id = ${sessionId}::uuid
    `.execute(db);
    return Number(rows.rows[0]?.total ?? "0");
  }
});
