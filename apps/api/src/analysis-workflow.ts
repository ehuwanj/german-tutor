import { randomUUID } from "node:crypto";
import { sql, type Kysely } from "kysely";
import {
  AnalysisClosureService,
  InProcessTaskPort,
  RetryClosureService,
  enqueueSessionAnalysis,
  mapAnalysisToLearningCommit,
  type PedagogyAnalysisProvider,
  type TaskPort,
} from "@ai-tutor/application";
import type {
  NormalizedUtteranceContract,
  SessionFeedbackResponseSchema,
} from "@ai-tutor/contracts";
import type { z } from "zod";
import {
  LearningCommitService,
  type Database,
  type JsonValue,
} from "@ai-tutor/data-supabase";

type FeedbackResponse = z.infer<typeof SessionFeedbackResponseSchema>;
export type TaskPayload = {
  userId: string;
  scenarioSessionId: string;
  analysisVersion: string;
};

const PROMPT = Object.freeze({
  key: "session-analysis",
  version: "p1.0",
  schemaVersion: 1,
});
interface AnalysisSessionRow {
  difficulty_mode: "easy" | "standard" | "hard";
  scenario_key: string;
  title_de: string;
  setting: string;
  learner_role: string;
  tutor_role: string;
  objectives: unknown;
  target_skill_ids: string[];
  target_vocabulary_item_ids: string[];
}
interface AnalysisMessageRow {
  id: string;
  role: NormalizedUtteranceContract["role"];
  modality: NormalizedUtteranceContract["modality"];
  transcript: string;
  speech_ms: number | null;
  asr_confidence: number | null;
  source_trust: NormalizedUtteranceContract["sourceTrust"];
  created_at: Date | string;
}

/** Production-shaped Step 9 coordinator. Local execution uses the same stable task identity Cloud Tasks will use. */
export class AnalysisWorkflow {
  private readonly commits: LearningCommitService;
  private readonly tasks: TaskPort;

  constructor(
    private readonly db: Kysely<Database>,
    private readonly provider: PedagogyAnalysisProvider,
    private readonly modelId: string,
    tasks?: TaskPort,
  ) {
    this.commits = new LearningCommitService(db);
    this.tasks =
      tasks ??
      new InProcessTaskPort({
        "session-analysis": async (payload) =>
          this.handleAnalysisTask(payload as TaskPayload),
      });
  }

  enqueue(userId: string, scenarioSessionId: string): Promise<void> {
    return enqueueSessionAnalysis(this.tasks, {
      userId,
      scenarioSessionId,
      analysisVersion: `${PROMPT.version}:${PROMPT.schemaVersion}:1`,
    });
  }

  async feedback(
    userId: string,
    scenarioSessionId: string,
  ): Promise<FeedbackResponse> {
    const analysis = await this.db
      .selectFrom("session_analyses")
      .select(["task_success", "strength", "retry_task"])
      .where("user_id", "=", userId)
      .where("scenario_session_id", "=", scenarioSessionId)
      .orderBy("applied_at", "desc")
      .executeTakeFirst();
    if (!analysis?.strength || !analysis.retry_task)
      throw new Error("analysis_pending");
    const items = await this.db
      .selectFrom("feedback_items")
      .selectAll()
      .where("user_id", "=", userId)
      .where("scenario_session_id", "=", scenarioSessionId)
      .orderBy("rank")
      .execute();
    const strength = analysis.strength as {
      explanation: string;
      quoteDe: string;
    };
    const retryTask = analysis.retry_task as {
      promptZh: string;
      expectedElementsDe: string[];
    };
    return {
      sessionId: scenarioSessionId,
      taskSuccess: analysis.task_success as FeedbackResponse["taskSuccess"],
      strength: { titleZh: strength.explanation, quoteDe: strength.quoteDe },
      items: items.map((item) => ({
        id: item.id as string,
        rank: item.rank as 1 | 2 | 3,
        titleZh: item.title_zh as string,
        explanationZh: item.explanation_zh as string | null,
        originalDe: item.original_text as string | null,
        correctedDe: item.corrected_text as string | null,
        naturalAlternativeDe: item.natural_alternative as string | null,
        userRating: item.user_rating as
          "helpful" | "not_helpful" | "not_an_error" | null,
      })),
      retryTask,
    };
  }

  async retry(input: {
    attemptId: string;
    userId: string;
    scenarioSessionId: string;
    utterance: NormalizedUtteranceContract;
  }) {
    const analysis = await this.db
      .selectFrom("session_analyses")
      .select("retry_task")
      .where("user_id", "=", input.userId)
      .where("scenario_session_id", "=", input.scenarioSessionId)
      .orderBy("applied_at", "desc")
      .executeTakeFirst();
    const session = await this.db
      .selectFrom("scenario_sessions")
      .select("difficulty_mode")
      .where("user_id", "=", input.userId)
      .where("id", "=", input.scenarioSessionId)
      .executeTakeFirst();
    if (!analysis?.retry_task || !session) throw new Error("analysis_pending");
    const task = analysis.retry_task as {
      targetSkillKey: string | null;
      targetExpressionKey: string | null;
      promptZh: string;
      expectedElementsDe: string[];
    };
    const skill = task.targetSkillKey
      ? await sql<{
          id: string;
        }>`select id from skill_definitions where key = ${task.targetSkillKey}`.execute(
          this.db,
        )
      : undefined;
    const vocabulary = task.targetExpressionKey
      ? await sql<{
          id: string;
        }>`select id from vocabulary_items where key = ${task.targetExpressionKey}`.execute(
          this.db,
        )
      : undefined;
    const service = new RetryClosureService(this.provider, {
      commitRetryEvidence: (value) => this.commits.commitRetryEvidence(value),
    });
    return service.execute({
      ...input,
      difficultyMode: session.difficulty_mode as "easy" | "standard" | "hard",
      ...(skill?.rows[0]?.id ? { targetSkillId: skill.rows[0].id } : {}),
      ...(vocabulary?.rows[0]?.id
        ? { targetVocabularyItemId: vocabulary.rows[0].id }
        : {}),
      retryTask: {
        promptZh: task.promptZh,
        expectedElementsDe: task.expectedElementsDe,
      },
    });
  }

  rate(
    userId: string,
    feedbackItemId: string,
    rating: "helpful" | "not_helpful" | "not_an_error",
  ): Promise<void> {
    return this.commits.rateFeedback(userId, feedbackItemId, rating);
  }

  async handleAnalysisTask(payload: TaskPayload): Promise<void> {
    const assembled = await this.assemble(
      payload.userId,
      payload.scenarioSessionId,
    );
    const closure = new AnalysisClosureService(
      this.provider,
      {
        save: async (entry) => {
          await this.db
            .insertInto("ai_output_quarantine")
            .values({
              id: randomUUID(),
              user_id: payload.userId,
              scenario_session_id: payload.scenarioSessionId,
              ai_execution_id: null,
              item_kind: entry.path,
              reason: quarantineReason(entry.stage),
              payload: { reason: entry.reason, value: safeJson(entry.value) },
              created_at: new Date(),
              purge_after: new Date(Date.now() + 90 * 86_400_000),
            })
            .execute();
        },
      },
      {
        commit: async ({ analysis }) =>
          this.commits.commit(
            mapAnalysisToLearningCommit(analysis, assembled.commitContext),
          ),
      },
    );
    await closure.execute(
      {
        scenarioSessionId: payload.scenarioSessionId,
        analysisVersion: payload.analysisVersion,
        transcript: assembled.transcript,
        context: assembled.providerContext,
      },
      assembled.validationContext,
    );
  }

  private async assemble(userId: string, sessionId: string) {
    const session =
      await sql<AnalysisSessionRow>`select s.difficulty_mode, d.scenario_key, d.title_de, d.setting, d.learner_role, d.tutor_role, d.objectives, d.target_skill_ids, d.target_vocabulary_item_ids from scenario_sessions s join scenario_definitions d on d.id=s.scenario_definition_id where s.id=${sessionId}::uuid and s.user_id=${userId}::uuid`.execute(
        this.db,
      );
    const row = session.rows[0];
    if (!row) throw new Error("not_found");
    const messages =
      await sql<AnalysisMessageRow>`select m.id, m.role, m.modality, m.transcript, m.speech_ms, m.asr_confidence, m.source_trust, m.created_at from messages m join conversations c on c.id=m.conversation_id where c.scenario_session_id=${sessionId}::uuid and m.user_id=${userId}::uuid and m.transcript is not null order by m.created_at, m.sequence_no`.execute(
        this.db,
      );
    const transcript: NormalizedUtteranceContract[] = messages.rows.map(
      (message) => ({
        role: message.role,
        modality: message.modality,
        transcript: message.transcript,
        speechMs: message.speech_ms ?? 0,
        asrConfidence: message.asr_confidence ?? undefined,
        isFinal: true,
        occurredAt: new Date(message.created_at).toISOString(),
        sourceTrust: message.source_trust,
      }),
    );
    const skills = await sql<{
      id: string;
      key: string;
    }>`select id, key from skill_definitions where id = any(${row.target_skill_ids}::uuid[])`.execute(
      this.db,
    );
    const expressions = await sql<{
      id: string;
      key: string;
      lemma: string;
    }>`select id, key, lemma from vocabulary_items where id = any(${row.target_vocabulary_item_ids}::uuid[])`.execute(
      this.db,
    );
    const checks = extractCheckKeys(row.objectives);
    const allowedSkillKeys = skills.rows.map((value) => value.key);
    const allowedExpressionKeys = expressions.rows.map((value) => value.key);
    return {
      transcript,
      providerContext: {
        scenarioBlock: JSON.stringify({
          scenarioKey: row.scenario_key,
          titleDe: row.title_de,
          setting: row.setting,
          learnerRole: row.learner_role,
          tutorRole: row.tutor_role,
          objectives: row.objectives,
        }),
        pendingSemanticCheckKeys: checks,
        allowedSkillKeys,
        allowedExpressionKeys,
        targetSummary: JSON.stringify({
          skills: allowedSkillKeys,
          expressions: expressions.rows.map((value) => ({
            key: value.key,
            lemma: value.lemma,
          })),
        }),
      },
      validationContext: {
        transcript,
        allowedSkillKeys: new Set(allowedSkillKeys),
        allowedExpressionKeys: new Set(allowedExpressionKeys),
        pendingSemanticCheckKeys: new Set(checks),
      },
      commitContext: {
        userId,
        scenarioSessionId: sessionId,
        analysisVersion: `${PROMPT.version}:${PROMPT.schemaVersion}:1`,
        promptKey: PROMPT.key,
        promptVersion: PROMPT.version,
        modelId: this.modelId,
        outputSchemaVersion: PROMPT.schemaVersion,
        difficultyMode: row.difficulty_mode,
        now: new Date().toISOString(),
        skillIdByKey: new Map(
          skills.rows.map((value) => [value.key, value.id]),
        ),
        vocabularyIdByLemma: new Map(
          expressions.rows.map((value) => [value.lemma, value.id]),
        ),
        messageIdByTurnIndex: new Map(
          messages.rows.map((value, index) => [index, value.id]),
        ),
      },
    };
  }
}

function extractCheckKeys(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((objective) => {
    if (typeof objective !== "object" || objective === null) return [];
    const checks = (objective as Record<string, unknown>).checks;
    if (!Array.isArray(checks)) return [];
    return checks
      .map((check) =>
        typeof check === "object" && check !== null
          ? (check as Record<string, unknown>).checkKey
          : undefined,
      )
      .filter((key): key is string => typeof key === "string");
  });
}
function quarantineReason(stage: string): string {
  return (
    (
      {
        parse: "schema_invalid",
        referential: "unknown_reference",
        grounding: "ungrounded",
        confidence: "low_confidence",
        privacy: "privacy_violation",
        policy: "policy_violation",
      } as Record<string, string>
    )[stage] ?? "policy_violation"
  );
}
function safeJson(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value ?? null)) as JsonValue;
}
