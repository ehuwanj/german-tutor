import { randomUUID } from "node:crypto";
import {
  learningRulesV1,
  applyVocabularyAttempt,
  isDisputeSuppressed,
  isQualifyingOccurrence,
  recomputeMasteryFromEffectiveEvidence,
  resolvePatternPriority,
  resolvePatternStatus,
  seedSkillState,
} from "@ai-tutor/domain";
import type { ErrorCategory, ErrorPatternStatus } from "@ai-tutor/domain";
import type {
  HintLevel,
  VocabularyAttemptKind,
  VocabularyProgress,
} from "@ai-tutor/domain";
import { sql, type Kysely, type Transaction } from "kysely";
import type { Database, JsonValue } from "./database.js";
import { OwnershipError } from "./repositories.js";

export interface CommitEvidence {
  sourceMessageId?: string;
  errorOccurrenceIndex?: number;
  skillId?: string;
  vocabularyItemId?: string;
  kind: string;
  hintLevel?: number;
  rawWeight: number;
  effectiveWeight: number;
  modality: "speech" | "text";
  confidence: number;
  independent: boolean;
  metadata?: Record<string, JsonValue>;
}
export interface CommitOccurrence {
  sourceMessageId?: string;
  skillId?: string;
  category: string;
  normalizedKey: string;
  originalText: string;
  correctedText: string;
  confidence: number;
  blockedCommunication: boolean;
  localizationConfidence?: number;
}
export interface CommitFeedback {
  rank: 1 | 2 | 3;
  category: string;
  titleZh: string;
  explanationZh?: string;
  originalText?: string;
  correctedText?: string;
  naturalAlternative?: string;
  communicationImpact: string;
  confidence?: number;
  occurrenceIndex?: number;
}
export interface CommitReview {
  sourceType: string;
  sourceId?: string;
  reviewType: string;
  skillId?: string;
  vocabularyItemId?: string;
  payload: Record<string, JsonValue>;
  intervalIndex: number;
  dueAt: string;
}
export interface ValidatedLearningCommit {
  userId: string;
  scenarioSessionId: string;
  analysisVersion: string;
  promptKey: string;
  promptVersion: string;
  modelId: string;
  outputSchemaVersion: number;
  learningRulesVersion: number;
  taskSuccess: string;
  comprehensibility?: string;
  audioQualityObserved?: string;
  overallConfidence?: number;
  strength?: Record<string, JsonValue>;
  retryTask?: Record<string, JsonValue>;
  satisfiedSemanticChecks?: string[];
  occurrences: CommitOccurrence[];
  evidence: CommitEvidence[];
  feedback: CommitFeedback[];
  reviewItems: CommitReview[];
}
export interface LearningCommitResult {
  analysisId: string;
  applied: boolean;
}
export type LearningCommitStage =
  | "analysis"
  | "occurrences"
  | "evidence"
  | "feedback"
  | "reviews"
  | "learner_state"
  | "session";
export interface LearningCommitOptions {
  afterStage?: (stage: LearningCommitStage) => void | Promise<void>;
}

export class LearningCommitService {
  constructor(
    private readonly db: Kysely<Database>,
    private readonly options: LearningCommitOptions = {},
  ) {}
  commit(input: ValidatedLearningCommit): Promise<LearningCommitResult> {
    return this.db
      .transaction()
      .execute((trx) => applyCommit(trx, input, this.options));
  }
  async disputeFeedback(userId: string, feedbackItemId: string): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      const item = await trx
        .selectFrom("feedback_items")
        .selectAll()
        .where("id", "=", feedbackItemId)
        .where("user_id", "=", userId)
        .forUpdate()
        .executeTakeFirst();
      if (!item) throw new OwnershipError();
      if (item.user_rating === "not_an_error") return;
      await trx
        .updateTable("feedback_items")
        .set({ user_rating: "not_an_error", rated_at: new Date() })
        .where("id", "=", feedbackItemId)
        .where("user_id", "=", userId)
        .execute();
      const occurrenceId = item.error_occurrence_id as string | null;
      let affectedSkillIds: string[] = [];
      let affectedVocabularyIds: string[] = [];
      if (occurrenceId) {
        const affected = await trx
          .selectFrom("learning_evidence")
          .select(["skill_id", "vocabulary_item_id"])
          .where("error_occurrence_id", "=", occurrenceId)
          .where("user_id", "=", userId)
          .execute();
        affectedSkillIds = [
          ...new Set(
            affected
              .map((row) => row.skill_id)
              .filter((id): id is string => typeof id === "string"),
          ),
        ];
        affectedVocabularyIds = [
          ...new Set(
            affected
              .map((row) => row.vocabulary_item_id)
              .filter((id): id is string => typeof id === "string"),
          ),
        ];
        await trx
          .updateTable("error_occurrences")
          .set({ disputed: true })
          .where("id", "=", occurrenceId)
          .where("user_id", "=", userId)
          .execute();
        await trx
          .updateTable("learning_evidence")
          .set({ disputed: true })
          .where("error_occurrence_id", "=", occurrenceId)
          .where("user_id", "=", userId)
          .execute();
      }
      await replaySkillStates(
        trx,
        userId,
        "dispute",
        item.scenario_session_id as string,
        (item.session_analysis_id as string | null) ?? undefined,
        undefined,
        affectedSkillIds,
      );
      await replayErrorPatterns(
        trx,
        userId,
        "dispute",
        item.scenario_session_id as string,
        (item.session_analysis_id as string | null) ?? undefined,
      );
      await replayVocabularyStates(
        trx,
        userId,
        "dispute",
        item.scenario_session_id as string,
        (item.session_analysis_id as string | null) ?? undefined,
        undefined,
        affectedVocabularyIds,
      );
    });
  }

  async rateFeedback(
    userId: string,
    feedbackItemId: string,
    rating: "helpful" | "not_helpful" | "not_an_error",
  ): Promise<void> {
    if (rating === "not_an_error") {
      await this.disputeFeedback(userId, feedbackItemId);
      return;
    }
    const updated = await this.db
      .updateTable("feedback_items")
      .set({ user_rating: rating, rated_at: new Date() })
      .where("id", "=", feedbackItemId)
      .where("user_id", "=", userId)
      .executeTakeFirst();
    if (Number(updated.numUpdatedRows) === 0) throw new OwnershipError();
  }

  async commitRetryEvidence(input: {
    attemptId: string;
    userId: string;
    scenarioSessionId: string;
    skillId?: string;
    vocabularyItemId?: string;
    kind: string;
    hintLevel: number;
    rawWeight: number;
    effectiveWeight: number;
    modality: "speech" | "text";
    confidence: number;
    independent: boolean;
    learningRulesVersion: number;
  }): Promise<{ applied: boolean }> {
    if (!input.skillId && !input.vocabularyItemId)
      throw new Error("retry evidence requires a learning target");
    return this.db.transaction().execute(async (trx) => {
      const existing = await trx
        .selectFrom("learning_evidence")
        .select("id")
        .where("user_id", "=", input.userId)
        .where("scenario_session_id", "=", input.scenarioSessionId)
        .where(sql<boolean>`metadata ->> 'retryAttemptId' = ${input.attemptId}`)
        .executeTakeFirst();
      if (existing) return { applied: false };
      const session = await trx
        .selectFrom("scenario_sessions")
        .select("id")
        .where("id", "=", input.scenarioSessionId)
        .where("user_id", "=", input.userId)
        .forUpdate()
        .executeTakeFirst();
      if (!session) throw new OwnershipError();
      await trx
        .insertInto("learning_evidence")
        .values({
          id: randomUUID(),
          user_id: input.userId,
          scenario_session_id: input.scenarioSessionId,
          session_analysis_id: null,
          source_message_id: null,
          error_occurrence_id: null,
          skill_id: input.skillId ?? null,
          vocabulary_item_id: input.vocabularyItemId ?? null,
          kind: input.kind,
          hint_level: input.hintLevel,
          raw_weight: input.rawWeight,
          effective_weight: input.effectiveWeight,
          modality: input.modality,
          confidence: input.confidence,
          disputed: false,
          learning_rules_version: input.learningRulesVersion,
          prompt_version: "p1.0",
          model_id: null,
          metadata: {
            independent: input.independent,
            retryAttemptId: input.attemptId,
          },
          created_at: new Date(),
        })
        .execute();
      if (input.skillId)
        await replaySkillStates(
          trx,
          input.userId,
          "retry_result",
          input.scenarioSessionId,
          undefined,
          undefined,
          [input.skillId],
        );
      if (input.vocabularyItemId)
        await replayVocabularyStates(
          trx,
          input.userId,
          "retry_result",
          input.scenarioSessionId,
          undefined,
          undefined,
          [input.vocabularyItemId],
        );
      if (input.kind === "spoken_error") {
        const sourceId = input.skillId ?? input.vocabularyItemId!;
        await trx
          .insertInto("review_items")
          .values({
            id: randomUUID(),
            user_id: input.userId,
            source_type: "retry_target",
            source_id: sourceId,
            review_type: "spoken_production",
            skill_id: input.skillId ?? null,
            vocabulary_item_id: input.vocabularyItemId ?? null,
            payload: { retryAttemptId: input.attemptId },
            interval_index: 0,
            due_at: new Date(),
            status: "due",
            origin_scenario_session_id: input.scenarioSessionId,
            learning_rules_version: input.learningRulesVersion,
          })
          .onConflict((oc) =>
            oc
              .columns([
                "user_id",
                "source_type",
                "source_id",
                "learning_rules_version",
              ])
              .doNothing(),
          )
          .execute();
      }
      return { applied: true };
    });
  }
}

async function applyCommit(
  trx: Transaction<Database>,
  input: ValidatedLearningCommit,
  options: LearningCommitOptions,
): Promise<LearningCommitResult> {
  const session = await trx
    .selectFrom("scenario_sessions")
    .select("id")
    .where("id", "=", input.scenarioSessionId)
    .where("user_id", "=", input.userId)
    .forUpdate()
    .executeTakeFirst();
  if (!session) throw new OwnershipError();
  const analysisId = randomUUID();
  const inserted = await trx
    .insertInto("session_analyses")
    .values({
      id: analysisId,
      scenario_session_id: input.scenarioSessionId,
      user_id: input.userId,
      analysis_version: input.analysisVersion,
      prompt_key: input.promptKey,
      prompt_version: input.promptVersion,
      model_id: input.modelId,
      output_schema_version: input.outputSchemaVersion,
      learning_rules_version: input.learningRulesVersion,
      task_success: input.taskSuccess,
      comprehensibility: input.comprehensibility ?? null,
      audio_quality_observed: input.audioQualityObserved ?? null,
      overall_confidence: input.overallConfidence ?? null,
      strength: input.strength
        ? (JSON.stringify(input.strength) as JsonValue)
        : null,
      retry_task: input.retryTask
        ? (JSON.stringify(input.retryTask) as JsonValue)
        : null,
      // node-postgres treats a JavaScript array as a PostgreSQL array. Explicit
      // serialization is required for a jsonb array.
      satisfied_semantic_checks: JSON.stringify(
        input.satisfiedSemanticChecks ?? [],
      ) as JsonValue,
      applied_at: new Date(),
    })
    .onConflict((oc) =>
      oc.columns(["scenario_session_id", "analysis_version"]).doNothing(),
    )
    .returning("id")
    .executeTakeFirst();
  if (!inserted) {
    const existing = await trx
      .selectFrom("session_analyses")
      .select("id")
      .where("scenario_session_id", "=", input.scenarioSessionId)
      .where("user_id", "=", input.userId)
      .where("analysis_version", "=", input.analysisVersion)
      .executeTakeFirstOrThrow();
    return { analysisId: existing.id, applied: false };
  }
  await options.afterStage?.("analysis");
  const occurrenceIds = input.occurrences.map(() => randomUUID());
  if (input.occurrences.length)
    await trx
      .insertInto("error_occurrences")
      .values(
        input.occurrences.map((o, i) => ({
          id: occurrenceIds[i]!,
          user_id: input.userId,
          scenario_session_id: input.scenarioSessionId,
          session_analysis_id: analysisId,
          source_message_id: o.sourceMessageId ?? null,
          skill_id: o.skillId ?? null,
          category: o.category,
          normalized_key: o.normalizedKey,
          original_text: o.originalText,
          corrected_text: o.correctedText,
          confidence: o.confidence,
          blocked_communication: o.blockedCommunication,
          localization_confidence: o.localizationConfidence ?? null,
          disputed: false,
          learning_rules_version: input.learningRulesVersion,
          created_at: new Date(),
        })),
      )
      .execute();
  await options.afterStage?.("occurrences");
  if (input.evidence.length)
    await trx
      .insertInto("learning_evidence")
      .values(
        input.evidence.map((e) => ({
          id: randomUUID(),
          user_id: input.userId,
          scenario_session_id: input.scenarioSessionId,
          session_analysis_id: analysisId,
          source_message_id: e.sourceMessageId ?? null,
          error_occurrence_id:
            e.errorOccurrenceIndex === undefined
              ? null
              : (occurrenceIds[e.errorOccurrenceIndex] ?? null),
          skill_id: e.skillId ?? null,
          vocabulary_item_id: e.vocabularyItemId ?? null,
          kind: e.kind,
          hint_level: e.hintLevel ?? null,
          raw_weight: e.rawWeight,
          effective_weight: e.effectiveWeight,
          modality: e.modality,
          confidence: e.confidence,
          disputed: false,
          learning_rules_version: input.learningRulesVersion,
          prompt_version: input.promptVersion,
          model_id: input.modelId,
          metadata: {
            ...(e.metadata ?? {}),
            independent: e.independent,
          } as JsonValue,
          created_at: new Date(),
        })),
      )
      .execute();
  await options.afterStage?.("evidence");
  if (input.feedback.length)
    await trx
      .insertInto("feedback_items")
      .values(
        input.feedback.map((f) => ({
          user_id: input.userId,
          scenario_session_id: input.scenarioSessionId,
          session_analysis_id: analysisId,
          error_occurrence_id:
            f.occurrenceIndex === undefined
              ? null
              : (occurrenceIds[f.occurrenceIndex] ?? null),
          rank: f.rank,
          category: f.category,
          title_zh: f.titleZh,
          explanation_zh: f.explanationZh ?? null,
          original_text: f.originalText ?? null,
          corrected_text: f.correctedText ?? null,
          natural_alternative: f.naturalAlternative ?? null,
          communication_impact: f.communicationImpact,
          confidence: f.confidence ?? null,
        })),
      )
      .execute();
  await options.afterStage?.("feedback");
  for (const item of input.reviewItems) {
    // A fresh qualifying occurrence may reactivate a retired target. Updating
    // only retired rows preserves ordinary idempotency and the learner's current
    // schedule while satisfying docs/13 §7.2's explicit reactivation rule.
    await trx
      .updateTable("review_items")
      .set({
        review_type: item.reviewType,
        skill_id: item.skillId ?? null,
        vocabulary_item_id: item.vocabularyItemId ?? null,
        payload: item.payload as JsonValue,
        interval_index: item.intervalIndex,
        due_at: item.dueAt,
        status: "scheduled",
        consecutive_unassisted_successes: 0,
        origin_scenario_session_id: input.scenarioSessionId,
      })
      .where("user_id", "=", input.userId)
      .where("source_type", "=", item.sourceType)
      .where("source_id", "=", item.sourceId ?? null)
      .where("learning_rules_version", "=", input.learningRulesVersion)
      .where("status", "=", "retired")
      .execute();
    await trx
      .insertInto("review_items")
      .values({
        id: randomUUID(),
        user_id: input.userId,
        source_type: item.sourceType,
        source_id: item.sourceId ?? null,
        review_type: item.reviewType,
        skill_id: item.skillId ?? null,
        vocabulary_item_id: item.vocabularyItemId ?? null,
        payload: item.payload as JsonValue,
        interval_index: item.intervalIndex,
        due_at: item.dueAt,
        status: "scheduled",
        origin_scenario_session_id: input.scenarioSessionId,
        learning_rules_version: input.learningRulesVersion,
      })
      .onConflict((oc) =>
        oc
          .columns([
            "user_id",
            "source_type",
            "source_id",
            "learning_rules_version",
          ])
          .doNothing(),
      )
      .execute();
  }
  await options.afterStage?.("reviews");
  await replaySkillStates(
    trx,
    input.userId,
    "session_analysis",
    input.scenarioSessionId,
    analysisId,
    input,
  );
  await replayErrorPatterns(
    trx,
    input.userId,
    "session_analysis",
    input.scenarioSessionId,
    analysisId,
    input,
  );
  await replayVocabularyStates(
    trx,
    input.userId,
    "session_analysis",
    input.scenarioSessionId,
    analysisId,
    input,
  );
  await options.afterStage?.("learner_state");
  await trx
    .updateTable("scenario_sessions")
    .set({ state: "feedback_ready", task_success: input.taskSuccess })
    .where("id", "=", input.scenarioSessionId)
    .where("user_id", "=", input.userId)
    .execute();
  await options.afterStage?.("session");
  return { analysisId, applied: true };
}

function evidenceToVocabularyAttempt(
  kind: string,
): VocabularyAttemptKind | undefined {
  switch (kind) {
    case "recognition_success":
      return "recognition_success";
    case "spoken_unassisted_success":
    case "spoken_hinted_success":
      return "spoken_production_success";
    case "spoken_error":
      return "spoken_production_failure";
    case "self_correction":
      return "recall_success";
    default:
      return undefined;
  }
}

async function replayVocabularyStates(
  trx: Transaction<Database>,
  userId: string,
  cause: string,
  sessionId: string,
  analysisId?: string,
  provenance?: ValidatedLearningCommit,
  requiredVocabularyIds: readonly string[] = [],
): Promise<void> {
  const evidence = await trx
    .selectFrom("learning_evidence")
    .select([
      "id",
      "vocabulary_item_id",
      "kind",
      "hint_level",
      "scenario_session_id",
      "created_at",
      "learning_rules_version",
      "metadata",
    ])
    .where("user_id", "=", userId)
    .where("disputed", "=", false)
    .where("vocabulary_item_id", "is not", null)
    .orderBy("created_at")
    .orderBy("id")
    .execute();
  const grouped = new Map<string, typeof evidence>();
  for (const row of evidence) {
    const list = grouped.get(row.vocabulary_item_id!) ?? [];
    list.push(row);
    grouped.set(row.vocabulary_item_id!, list);
  }
  for (const id of requiredVocabularyIds)
    if (!grouped.has(id)) grouped.set(id, []);
  for (const [vocabularyItemId, chain] of grouped) {
    const before = await trx
      .selectFrom("vocabulary_states")
      .selectAll()
      .where("user_id", "=", userId)
      .where("vocabulary_item_id", "=", vocabularyItemId)
      .forUpdate()
      .executeTakeFirst();
    let progress: VocabularyProgress = {
      stage: "unknown",
      unassistedSuccessSessionIds: [],
      unassistedSuccessDates: [],
      consecutiveSpokenFailures: 0,
      currentHintDependencyLevel: 0,
      recentHintLevels: [],
      recentSpokenOutcomes: [],
    };
    let seenCount = 0,
      recallSuccessCount = 0,
      spokenSuccessCount = 0,
      spokenFailureCount = 0;
    let lastSeenAt: Date | null = null,
      lastProducedAt: Date | null = null;
    for (const row of chain) {
      const attemptKind = evidenceToVocabularyAttempt(row.kind);
      if (!attemptKind) continue;
      const occurredAt = new Date(row.created_at);
      const metadata = row.metadata;
      const occurredOn =
        typeof metadata === "object" &&
        metadata !== null &&
        !Array.isArray(metadata) &&
        typeof metadata.occurredOn === "string"
          ? metadata.occurredOn
          : occurredAt.toISOString().slice(0, 10);
      progress = applyVocabularyAttempt(progress, {
        kind: attemptKind,
        hintLevel: (row.hint_level ?? 0) as HintLevel,
        sessionId: row.scenario_session_id,
        occurredOn,
      });
      seenCount += 1;
      lastSeenAt = occurredAt;
      if (attemptKind === "recall_success") recallSuccessCount += 1;
      if (attemptKind === "spoken_production_success") {
        spokenSuccessCount += 1;
        lastProducedAt = occurredAt;
      }
      if (attemptKind === "spoken_production_failure") spokenFailureCount += 1;
    }
    const last = chain.at(-1);
    const after = {
      stage: progress.stage,
      seen_count: seenCount,
      recall_success_count: recallSuccessCount,
      spoken_success_count: spokenSuccessCount,
      spoken_failure_count: spokenFailureCount,
      consecutive_spoken_failures: progress.consecutiveSpokenFailures,
      current_hint_dependency_level: progress.currentHintDependencyLevel,
      last_seen_at: lastSeenAt,
      last_produced_at: lastProducedAt,
      learning_rules_version:
        last?.learning_rules_version ?? learningRulesV1.version,
    };
    await trx
      .insertInto("vocabulary_states")
      .values({
        user_id: userId,
        vocabulary_item_id: vocabularyItemId,
        ...after,
        next_review_at: before?.next_review_at ?? null,
      })
      .onConflict((oc) =>
        oc.columns(["user_id", "vocabulary_item_id"]).doUpdateSet(after),
      )
      .execute();
    await trx
      .insertInto("learner_state_mutations")
      .values({
        user_id: userId,
        entity_table: "vocabulary_states",
        entity_key: vocabularyItemId,
        operation: before ? "update" : "insert",
        before_state: (before ?? null) as JsonValue | null,
        after_state: after as unknown as JsonValue,
        cause,
        scenario_session_id: sessionId,
        session_analysis_id: analysisId ?? null,
        learning_rules_version: after.learning_rules_version,
        prompt_version: provenance?.promptVersion ?? null,
        model_id: provenance?.modelId ?? null,
        created_at: new Date(),
      })
      .execute();
  }
}

async function replayErrorPatterns(
  trx: Transaction<Database>,
  userId: string,
  cause: string,
  sessionId: string,
  analysisId?: string,
  provenance?: ValidatedLearningCommit,
): Promise<void> {
  const occurrences = await trx
    .selectFrom("error_occurrences")
    .selectAll()
    .where("user_id", "=", userId)
    .orderBy("created_at")
    .orderBy("id")
    .execute();
  const existing = await trx
    .selectFrom("error_patterns")
    .selectAll()
    .where("user_id", "=", userId)
    .forUpdate()
    .execute();
  const byKey = new Map<string, typeof occurrences>();
  for (const occurrence of occurrences) {
    const list = byKey.get(occurrence.normalized_key) ?? [];
    list.push(occurrence);
    byKey.set(occurrence.normalized_key, list);
  }
  for (const prior of existing) {
    const key = prior.normalized_key as string;
    if (!byKey.has(key)) byKey.set(key, []);
  }
  const now = Date.now();
  for (const [normalizedKey, all] of byKey) {
    const before = existing.find((row) => row.normalized_key === normalizedKey);
    if (all.length === 0 && !before) continue;
    const qualifying = all.filter((row) =>
      isQualifyingOccurrence({
        category: row.category as ErrorCategory,
        confidence: row.confidence,
        disputed: row.disputed,
        sourceUtteranceEvidenceEligible: true,
      }),
    );
    const basis = qualifying.length > 0 ? qualifying : all;
    const first = basis.at(0);
    const last = basis.at(-1);
    if (!first || !last) continue;
    const distinctSessionCount = new Set(
      qualifying.map((row) => row.scenario_session_id),
    ).size;
    const meanConfidence =
      qualifying.length === 0
        ? 0
        : qualifying.reduce((sum, row) => sum + row.confidence, 0) /
          qualifying.length;
    const aggregate = {
      status: (before?.status ?? "candidate") as ErrorPatternStatus,
      occurrenceCount: qualifying.length,
      distinctSessionCount,
      disputedCount: all.filter((row) => row.disputed).length,
      recentSuccessCount: 0,
      recentSuccessSessionCount: 0,
      meanConfidence,
      blockedObjective: qualifying.some((row) => row.blocked_communication),
      skillInActiveGoalDomain: false,
      daysSinceLastOccurrence: Math.max(
        0,
        Math.floor((now - new Date(last.created_at).getTime()) / 86_400_000),
      ),
      daysSinceFirstOccurrence: Math.max(
        0,
        Math.floor(
          (new Date(last.created_at).getTime() -
            new Date(first.created_at).getTime()) /
            86_400_000,
        ),
      ),
      hasNewQualifyingOccurrence:
        provenance !== undefined &&
        qualifying.some((row) => row.session_analysis_id === analysisId),
    };
    const status = resolvePatternStatus(aggregate);
    const after = {
      user_id: userId,
      normalized_key: normalizedKey,
      category: first.category,
      skill_id: first.skill_id,
      status,
      occurrence_count: qualifying.length,
      distinct_session_count: distinctSessionCount,
      disputed_count: aggregate.disputedCount,
      recent_success_count: 0,
      mean_confidence: meanConfidence,
      priority: resolvePatternPriority(aggregate),
      example_corrected_text: last.corrected_text,
      first_occurred_at: first.created_at,
      last_occurred_at: last.created_at,
      last_success_at: before?.last_success_at ?? null,
      suppressed: isDisputeSuppressed({
        occurrenceCount: all.length,
        disputedCount: aggregate.disputedCount,
      }),
      learning_rules_version:
        provenance?.learningRulesVersion ?? last.learning_rules_version,
    };
    const patternId = (before?.id as string | undefined) ?? randomUUID();
    await trx
      .insertInto("error_patterns")
      .values({ id: patternId, ...after })
      .onConflict((oc) =>
        oc.columns(["user_id", "normalized_key"]).doUpdateSet(after),
      )
      .execute();
    if (
      provenance !== undefined &&
      qualifying.some((row) => row.session_analysis_id === analysisId)
    ) {
      await trx
        .insertInto("review_items")
        .values({
          id: randomUUID(),
          user_id: userId,
          source_type: "error_pattern",
          source_id: patternId,
          review_type: "correction_rebuild",
          skill_id: first.skill_id,
          vocabulary_item_id: null,
          payload: { normalizedKey },
          interval_index: 0,
          due_at: new Date(),
          status: "due",
          origin_scenario_session_id: sessionId,
          learning_rules_version: after.learning_rules_version,
        })
        .onConflict((oc) =>
          oc
            .columns([
              "user_id",
              "source_type",
              "source_id",
              "learning_rules_version",
            ])
            .doNothing(),
        )
        .execute();
    }
    await trx
      .insertInto("learner_state_mutations")
      .values({
        user_id: userId,
        entity_table: "error_patterns",
        entity_key: normalizedKey,
        operation: before
          ? before.status === status
            ? "update"
            : "status_change"
          : "insert",
        before_state: (before ?? null) as JsonValue | null,
        after_state: after as unknown as JsonValue,
        cause,
        scenario_session_id: sessionId,
        session_analysis_id: analysisId ?? null,
        learning_rules_version: after.learning_rules_version,
        prompt_version: provenance?.promptVersion ?? null,
        model_id: provenance?.modelId ?? null,
        created_at: new Date(),
      })
      .execute();
  }
}

// Replaying the immutable evidence chain makes a dispute reversible without
// subtracting a historical delta. Constants mirror rules config v1; evidence
// records retain their rule version for a future version-specific replayer.
async function replaySkillStates(
  trx: Transaction<Database>,
  userId: string,
  cause: string,
  sessionId: string,
  analysisId?: string,
  provenance?: ValidatedLearningCommit,
  requiredSkillIds: readonly string[] = [],
): Promise<void> {
  const rows = await trx
    .selectFrom("learning_evidence")
    .select([
      "id",
      "skill_id",
      "effective_weight",
      "created_at",
      "learning_rules_version",
      "metadata",
    ])
    .where("user_id", "=", userId)
    .where("disputed", "=", false)
    .where("skill_id", "is not", null)
    .orderBy("created_at")
    .orderBy("id")
    .execute();
  const grouped = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = grouped.get(row.skill_id!) ?? [];
    list.push(row);
    grouped.set(row.skill_id!, list);
  }
  for (const skillId of requiredSkillIds)
    if (!grouped.has(skillId)) grouped.set(skillId, []);
  for (const [skillId, chain] of grouped) {
    const before = await trx
      .selectFrom("skill_states")
      .selectAll()
      .where("user_id", "=", userId)
      .where("skill_id", "=", skillId)
      .forUpdate()
      .executeTakeFirst();
    const replayed = recomputeMasteryFromEffectiveEvidence(
      seedSkillState("insideBand"),
      chain.map((item) => ({
        effectiveWeight: item.effective_weight,
        independent:
          typeof item.metadata === "object" &&
          item.metadata !== null &&
          !Array.isArray(item.metadata) &&
          item.metadata.independent === true,
      })),
    );
    const last = chain.at(-1);
    const after = {
      mastery: replayed.mastery,
      estimate_confidence: replayed.estimateConfidence,
      evidence_count: replayed.evidenceCount,
      last_practiced_at: last?.created_at ?? null,
      learning_rules_version:
        last?.learning_rules_version ?? learningRulesV1.version,
    };
    await trx
      .insertInto("skill_states")
      .values({
        user_id: userId,
        skill_id: skillId,
        ...after,
        trend: before?.trend ?? "unknown",
        last_unassisted_spoken_success_at:
          before?.last_unassisted_spoken_success_at ?? null,
        next_review_at: before?.next_review_at ?? null,
      })
      .onConflict((oc) =>
        oc.columns(["user_id", "skill_id"]).doUpdateSet(after),
      )
      .execute();
    await trx
      .insertInto("learner_state_mutations")
      .values({
        user_id: userId,
        entity_table: "skill_states",
        entity_key: skillId,
        operation: before ? "update" : "insert",
        before_state: (before ?? null) as JsonValue | null,
        after_state: after as unknown as JsonValue,
        cause,
        scenario_session_id: sessionId,
        session_analysis_id: analysisId ?? null,
        learning_rules_version:
          provenance?.learningRulesVersion ??
          last?.learning_rules_version ??
          learningRulesV1.version,
        prompt_version: provenance?.promptVersion ?? null,
        model_id: provenance?.modelId ?? null,
        created_at: new Date(),
      })
      .execute();
  }
}
