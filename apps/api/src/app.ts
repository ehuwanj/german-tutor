import { randomUUID } from "node:crypto";
import Fastify, {
  LogController,
  type FastifyInstance,
  type FastifyRequest,
} from "fastify";
import rateLimit from "@fastify/rate-limit";
import { z, type ZodType } from "zod";
import {
  BaselineSessionRequestSchema,
  CreateScenarioSessionRequestSchema,
  DailyMissionResponseSchema,
  DueReviewResponseSchema,
  EntitlementsResponseSchema,
  FeedbackRatingRequestSchema,
  generateOpenApiDocument,
  OnboardingRequestSchema,
  OnboardingResponseSchema,
  LearnerSettingsResponseSchema,
  ProgressSummaryResponseSchema,
  RealtimeCallRequestSchema,
  RealtimeCallResponseSchema,
  RetryAssessmentSchema,
  RetryAttemptRequestSchema,
  ReviewResultRequestSchema,
  ScenarioRecommendationsResponseSchema,
  ScenarioVocabularyResponseSchema,
  ScenarioSessionResponseSchema,
  SessionFeedbackResponseSchema,
  SessionUsageRequestSchema,
  SubmitUtteranceRequestSchema,
  SubmitUtteranceResponseSchema,
} from "@ai-tutor/contracts";
import type { ApiConfig } from "./config.js";
import {
  AuthenticationError,
  createJwksVerifier,
  type AuthVerifier,
} from "./auth.js";
import { FakeLifecycleStore, type FakeSession } from "./fake-store.js";
import type { JsonValue } from "@ai-tutor/data-supabase";
import type { RealtimeVoiceProvider } from "@ai-tutor/application";
import type {
  NormalizedUtteranceContract,
  RetryAssessment,
} from "@ai-tutor/contracts";

interface FakeFeedbackAnalysis {
  taskSuccess: "full" | "partial" | "not_achieved";
  strength: { explanation: string; quoteDe: string };
  feedbackItems: Array<{
    rank: 1 | 2 | 3;
    title: string;
    explanation: string;
    originalDe: string | null;
    correctedDe: string | null;
    naturalAlternativeDe: string | null;
  }>;
  retryTask: { prompt: string; expectedElementsDe: string[] };
}

export interface BuildAppOptions {
  config: ApiConfig;
  readiness?: () => boolean | Promise<boolean>;
  authVerifier?: AuthVerifier;
  store?: FakeLifecycleStore;
  commandExecutor?: CommandExecutor;
  realtimeProvider?: RealtimeVoiceProvider;
  realtimeInstructions?: (scenarioKey: string) => string;
  pedagogicalClosure?: PedagogicalClosure;
  adaptiveLearning?: AdaptiveLearning;
  scenarioVocabulary?: (scenarioKey: string) => Promise<unknown | null>;
}
export interface AdaptiveLearning {
  baseline(userId: string, speechSeconds: number): Promise<unknown>;
  dueReviews(userId: string): Promise<unknown>;
  recordReview(
    userId: string,
    reviewItemId: string,
    input: {
      outcome: "unassisted_success" | "hinted_success" | "failure";
      hintLevelUsed: number;
    },
    now: string,
  ): Promise<void>;
  progress(userId: string, now: string): Promise<unknown>;
  /** Ranked recommendations driven by learner state (docs/13 §8). */
  recommendations?(userId: string): Promise<unknown>;
  /** One mission per learner local date, selected by the docs/13 §9 policy. */
  dailyMission?(userId: string, now: string): Promise<unknown>;
}
export interface PedagogicalClosure {
  enqueue(userId: string, scenarioSessionId: string): Promise<void>;
  feedback(userId: string, scenarioSessionId: string): Promise<unknown>;
  retry(input: {
    attemptId: string;
    userId: string;
    scenarioSessionId: string;
    utterance: NormalizedUtteranceContract;
  }): Promise<{ assessment: RetryAssessment }>;
  rate(
    userId: string,
    feedbackItemId: string,
    rating: "helpful" | "not_helpful" | "not_an_error",
  ): Promise<void>;
}
export interface CommandExecutor {
  execute(
    input: {
      userId: string;
      key: string;
      endpoint: string;
      fingerprint: string;
    },
    work: () => Promise<{ status: number; body: JsonValue }>,
  ): Promise<{ status: number; body: JsonValue }>;
}
const uuidParams = z.object({ sessionId: z.string().uuid() });
const itemParams = z.object({ feedbackItemId: z.string().uuid() });
const reviewParams = z.object({ reviewItemId: z.string().uuid() });
const commandParams = z.object({
  sessionId: z.string().uuid(),
  command: z.string(),
});

export function buildApp({
  config,
  readiness = () => true,
  authVerifier = createJwksVerifier({
    jwksUrl: config.SUPABASE_JWKS_URL,
    issuer: config.SUPABASE_JWT_ISSUER,
  }),
  store = new FakeLifecycleStore(),
  commandExecutor,
  realtimeProvider,
  realtimeInstructions,
  pedagogicalClosure,
  adaptiveLearning,
  scenarioVocabulary,
}: BuildAppOptions): FastifyInstance {
  if (realtimeProvider) store.realtime = realtimeProvider;
  const app = Fastify({
    logger:
      config.NODE_ENV === "test"
        ? false
        : {
            level: config.LOG_LEVEL,
            serializers: {
              req: (req) => ({
                method: req.method,
                url: req.url,
                requestId: req.id,
              }),
            },
          },
    logController: new LogController({ disableRequestLogging: true }),
    requestIdHeader: "x-request-id",
    genReqId: () => randomUUID(),
  });
  void app.register(rateLimit, { max: 100, timeWindow: "1 minute" });
  app.setErrorHandler((error, request, reply) => {
    const message = error instanceof Error ? error.message : "internal_error";
    const code =
      error instanceof AuthenticationError
        ? "unauthorized"
        : message === "not_found"
          ? "not_found"
          : message === "idempotency_conflict"
            ? "idempotency_conflict"
            : message.startsWith("invalid_") || message.includes("insufficient")
              ? message
              : error instanceof z.ZodError
                ? "invalid_request"
                : "internal_error";
    const status =
      code === "unauthorized"
        ? 401
        : code === "not_found"
          ? 404
          : code === "internal_error"
            ? 500
            : 409;
    request.log.warn(
      { err: error, code, requestId: request.id },
      "request failed",
    );
    return reply
      .code(status)
      .send({ error: { code, message: code, requestId: request.id } });
  });
  app.get("/health/live", async () => ({ status: "ok" as const }));
  app.get("/health/ready", async (_request, reply) =>
    (await readiness())
      ? { status: "ready" as const }
      : reply.code(503).send({ status: "not_ready" }),
  );
  if (config.NODE_ENV !== "production" || config.EXPOSE_OPENAPI)
    app.get("/openapi.json", async () => generateOpenApiDocument());

  async function user(request: FastifyRequest): Promise<string> {
    return (await authVerifier.verify(request.headers.authorization)).userId;
  }
  function parse<T>(schema: ZodType<T>, value: unknown): T {
    return schema.parse(value);
  }
  function response<T>(schema: ZodType<T>, value: T): T {
    return schema.parse(value);
  }
  function sessionResponse(session: FakeSession) {
    return response(ScenarioSessionResponseSchema, {
      id: session.id,
      scenarioKey: session.scenarioKey,
      scenarioVersion: session.scenarioVersion,
      state: session.state,
      meaningfulSpokenTurns: session.meaningfulSpokenTurns,
      learningRulesVersion: session.learningRulesVersion,
    });
  }
  async function mutation<T>(
    request: FastifyRequest,
    userId: string,
    work: () =>
      Promise<{ status: number; body: T }> | { status: number; body: T },
  ): Promise<{ status: number; body: T }> {
    const key = request.headers["idempotency-key"];
    if (typeof key !== "string" || key.length < 8)
      throw new Error("invalid_idempotency_key");
    const fingerprint = `${userId}|${request.method}|${request.url}|${JSON.stringify(request.body ?? null)}`;
    if (commandExecutor) {
      const result = await commandExecutor.execute(
        {
          userId,
          key,
          endpoint: `${request.method} ${request.url}`,
          fingerprint,
        },
        async () => (await work()) as { status: number; body: JsonValue },
      );
      return result as { status: number; body: T };
    }
    const existing = store.idempotency.get(key);
    if (existing) {
      if (existing.fingerprint !== fingerprint)
        throw new Error("idempotency_conflict");
      return existing as { status: number; body: T };
    }
    const result = await work();
    store.idempotency.set(key, { fingerprint, ...result });
    return result;
  }

  app.post("/v1/onboarding", async (request, reply) => {
    const userId = await user(request);
    const body = parse(OnboardingRequestSchema, request.body);
    const result = await mutation(request, userId, async () => {
      await store.completeProfile(userId, body);
      return {
        status: 201,
        body: response(OnboardingResponseSchema, {
          userId,
          estimatedCefr: "unknown",
          nextStep: "baseline_speaking",
        }),
      };
    });
    return reply.code(result.status).send(result.body);
  });
  app.get("/v1/settings", async (request, reply) => {
    const userId = await user(request);
    const settings = await store.getSettings(userId);
    if (!settings)
      return reply.code(404).send({ error: { code: "not_found" } });
    return response(LearnerSettingsResponseSchema, settings);
  });
  app.post("/v1/baseline-sessions", async (request, reply) => {
    const userId = await user(request);
    const body = parse(BaselineSessionRequestSchema, request.body);
    const result = await mutation(request, userId, async () => {
      const assessment = adaptiveLearning
        ? await adaptiveLearning.baseline(userId, body.speechSeconds)
        : {
            schemaVersion: 1,
            estimatedCefr: "B1",
            bandConfidence: 0.1,
            dimensionBands: {
              fluency: "developing",
              grammar: "developing",
              activeVocabulary: "developing",
              comprehensibility: "developing",
              pragmatics: "developing",
            },
            observedErrorCandidates: [],
            producedExpressions: [],
            speechSeconds: body.speechSeconds,
            evidenceSufficient: body.speechSeconds >= 60,
            confidence: 0.1,
          };
      await store.markBaselineComplete(userId);
      return { status: 201, body: assessment };
    });
    return reply.code(result.status).send(result.body);
  });
  app.get("/v1/daily-missions/today", async (request) => {
    const userId = await user(request);
    if (adaptiveLearning?.dailyMission) {
      return response(
        DailyMissionResponseSchema,
        await adaptiveLearning.dailyMission(userId, new Date().toISOString()),
      );
    }
    return response(DailyMissionResponseSchema, {
      id: randomUUID(),
      localDate: new Date().toISOString().slice(0, 10),
      type: "scenario",
      selectionRule: "top_ranked_scenario",
      estimatedMinutes: 8,
      minMeaningfulSpokenTurns: 5,
      status: "planned",
      reasonTemplateKeys: ["mission.first_scenario"],
      reasonParams: {},
      targetKey: "housing.viewing_apartment",
    });
  });
  app.get("/v1/scenarios/:scenarioKey/vocabulary", async (request, reply) => {
    await user(request);
    const { scenarioKey } = z
      .object({ scenarioKey: z.string().regex(/^[a-z_]+\.[a-z_]+$/u) })
      .parse(request.params);
    if (!scenarioVocabulary)
      return reply
        .code(503)
        .send({ error: { code: "vocabulary_unavailable" } });
    const result = await scenarioVocabulary(scenarioKey);
    if (!result) throw new Error("not_found");
    return ScenarioVocabularyResponseSchema.parse(result);
  });
  app.get("/v1/scenarios/recommendations", async (request) => {
    const userId = await user(request);
    if (adaptiveLearning?.recommendations) {
      return response(
        ScenarioRecommendationsResponseSchema,
        await adaptiveLearning.recommendations(userId),
      );
    }
    return response(ScenarioRecommendationsResponseSchema, {
      items: [
        {
          scenarioKey: "housing.viewing_apartment",
          scenarioVersion: 1,
          title: "看房",
          domain: "housing",
          estimatedMinutes: 8,
          cefrMin: "B1",
          cefrMax: "B2",
          whyThisTemplateKeys: ["scenario.starter"],
        },
      ],
      nextCursor: null,
      hasMore: false,
    });
  });
  app.post("/v1/scenario-sessions", async (request, reply) => {
    const userId = await user(request);
    const body = parse(CreateScenarioSessionRequestSchema, request.body);
    const result = await mutation(request, userId, async () => ({
      status: 201,
      body: sessionResponse(
        await store.createSession(userId, body.scenarioKey),
      ),
    }));
    return reply.code(result.status).send(result.body);
  });
  app.get("/v1/scenario-sessions/:sessionId", async (request) => {
    const userId = await user(request);
    const { sessionId } = parse(uuidParams, request.params);
    return sessionResponse(await store.requireSession(userId, sessionId));
  });
  app.post(
    "/v1/scenario-sessions/:sessionId/commands/:command",
    async (request, reply) => {
      const userId = await user(request);
      const params = parse(commandParams, request.params);
      const result = await mutation(request, userId, async () => {
        const session = await store.requireSession(userId, params.sessionId);
        await store.command(
          session,
          params.command,
          request.headers["idempotency-key"] as string,
        );
        if (params.command === "begin_analysis" && pedagogicalClosure)
          await pedagogicalClosure.enqueue(userId, session.id);
        if (params.command === "publish_feedback")
          await store.publishFeedback(session);
        return { status: 200, body: sessionResponse(session) };
      });
      return reply.code(result.status).send(result.body);
    },
  );
  app.post(
    "/v1/scenario-sessions/:sessionId/realtime-call",
    async (request, reply) => {
      const userId = await user(request);
      const { sessionId } = parse(uuidParams, request.params);
      const body = parse(RealtimeCallRequestSchema, request.body);
      const result = await mutation(request, userId, async () => {
        const session = await store.requireSession(userId, sessionId);
        const call = await store.realtime.initializeCall({
          sessionId,
          sdpOffer: body.sdpOffer,
          safeConfiguration: {
            ...(config.OPENAI_REALTIME_INSTRUCTIONS || realtimeInstructions
              ? {
                  instructions:
                    config.OPENAI_REALTIME_INSTRUCTIONS ??
                    realtimeInstructions?.(session.scenarioKey),
                }
              : {}),
          },
        });
        return {
          status: 200,
          body: response(RealtimeCallResponseSchema, {
            ...call,
            voiceMode: "realtime",
          }),
        };
      });
      return reply.code(result.status).send(result.body);
    },
  );
  app.post(
    "/v1/scenario-sessions/:sessionId/utterances",
    async (request, reply) => {
      const userId = await user(request);
      const { sessionId } = parse(uuidParams, request.params);
      const body = parse(SubmitUtteranceRequestSchema, request.body);
      const result = await mutation(request, userId, async () => {
        const session = await store.requireSession(userId, sessionId);
        const classified = await store.utterance(session, body);
        return {
          status: 201,
          body: response(SubmitUtteranceResponseSchema, {
            messageId: classified.messageId,
            utteranceClass: classified.class,
            countsTowardTurnMinimum: classified.countsTowardTurnMinimum,
            evidenceEligible: classified.evidenceEligible,
            meaningfulSpokenTurns: session.meaningfulSpokenTurns,
          }),
        };
      });
      return reply.code(result.status).send(result.body);
    },
  );
  app.post("/v1/scenario-sessions/:sessionId/usage", async (request, reply) => {
    const userId = await user(request);
    const { sessionId } = parse(uuidParams, request.params);
    parse(SessionUsageRequestSchema, request.body);
    const result = await mutation(request, userId, async () => {
      await store.requireSession(userId, sessionId);
      return { status: 202, body: null };
    });
    return reply.code(result.status).send();
  });
  app.get("/v1/scenario-sessions/:sessionId/feedback", async (request) => {
    const userId = await user(request);
    const { sessionId } = parse(uuidParams, request.params);
    const session = await store.requireSession(userId, sessionId);
    if (pedagogicalClosure)
      return response(
        SessionFeedbackResponseSchema,
        await pedagogicalClosure.feedback(userId, sessionId),
      );
    const analysis = (await store.publishFeedback(
      session,
    )) as FakeFeedbackAnalysis;
    return response(SessionFeedbackResponseSchema, {
      sessionId,
      taskSuccess: analysis.taskSuccess,
      strength: {
        title: analysis.strength.explanation,
        quoteDe: analysis.strength.quoteDe,
      },
      items: analysis.feedbackItems.map((item, index) => ({
        id: session.feedbackIds[index]!,
        rank: item.rank,
        title: item.title,
        explanation: item.explanation,
        originalDe: item.originalDe,
        correctedDe: item.correctedDe,
        naturalAlternativeDe: item.naturalAlternativeDe,
      })),
      retryTask: analysis.retryTask,
    });
  });
  app.post(
    "/v1/scenario-sessions/:sessionId/retry-attempts",
    async (request, reply) => {
      const userId = await user(request);
      const { sessionId } = parse(uuidParams, request.params);
      const body = parse(RetryAttemptRequestSchema, request.body);
      const result = await mutation(request, userId, async () => {
        const session = await store.requireSession(userId, sessionId);
        const assessed = pedagogicalClosure
          ? (
              await pedagogicalClosure.retry({
                attemptId: request.headers["idempotency-key"] as string,
                userId,
                scenarioSessionId: sessionId,
                utterance: body.utterance,
              })
            ).assessment
          : await store.analysis.assessRetry({
              scenarioSessionId: sessionId,
              utterance: body.utterance,
            });
        session.retryOutcomeRecorded = true;
        return { status: 201, body: response(RetryAssessmentSchema, assessed) };
      });
      return reply.code(result.status).send(result.body);
    },
  );
  app.post("/v1/feedback/:feedbackItemId/rating", async (request, reply) => {
    const userId = await user(request);
    const { feedbackItemId } = parse(itemParams, request.params);
    const body = parse(FeedbackRatingRequestSchema, request.body);
    const result = await mutation(request, userId, async () => {
      if (pedagogicalClosure) {
        await pedagogicalClosure.rate(userId, feedbackItemId, body.rating);
        return { status: 204, body: null };
      }
      if (store.feedbackOwners.get(feedbackItemId) !== userId)
        throw new Error("not_found");
      return { status: 204, body: null };
    });
    return reply.code(result.status).send();
  });
  app.get("/v1/review-items/due", async (request) => {
    const userId = await user(request);
    if (adaptiveLearning)
      return response(
        DueReviewResponseSchema,
        await adaptiveLearning.dueReviews(userId),
      );
    return response(DueReviewResponseSchema, {
      items: [],
      nextCursor: null,
      hasMore: false,
    });
  });
  app.post(
    "/v1/review-items/:reviewItemId/attempts",
    async (request, reply) => {
      const userId = await user(request);
      const { reviewItemId } = parse(reviewParams, request.params);
      const body = parse(ReviewResultRequestSchema, request.body);
      const result = await mutation(request, userId, async () => {
        if (adaptiveLearning) {
          await adaptiveLearning.recordReview(
            userId,
            reviewItemId,
            body,
            new Date().toISOString(),
          );
          return { status: 204, body: null };
        }
        if (store.reviews.get(reviewItemId) !== userId)
          throw new Error("not_found");
        return { status: 204, body: null };
      });
      return reply.code(result.status).send();
    },
  );
  app.get("/v1/progress/summary", async (request) => {
    const userId = await user(request);
    if (adaptiveLearning)
      return response(
        ProgressSummaryResponseSchema,
        await adaptiveLearning.progress(userId, new Date().toISOString()),
      );
    const day = new Date().toISOString().slice(0, 10);
    return response(ProgressSummaryResponseSchema, {
      periodStart: day,
      periodEnd: day,
      meaningfulSpeakingSeconds: 0,
      speakingDays: 0,
      completedSessions: 0,
      improvingSkills: [],
      focusAreas: [],
      newlyProducedExpressions: 0,
      domainCompetence: [],
    });
  });
  app.get("/v1/entitlements", async (request) => {
    await user(request);
    return response(EntitlementsResponseSchema, {
      tier: "free",
      remainingSessions: 3,
      sessionLimit: 3,
      windowResetsAt: new Date(Date.now() + 604800000).toISOString(),
      speakingSecondsSoftLimit: null,
      measuredSpeakingSeconds: 0,
    });
  });
  return app;
}
