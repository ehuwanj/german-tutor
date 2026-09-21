import {
  OpenAPIRegistry,
  OpenApiGeneratorV3,
} from "@asteasolutions/zod-to-openapi";
import { z, type ZodType } from "zod";

import {
  ApiErrorSchema,
  BaselineAssessmentSchema,
  BaselineSessionRequestSchema,
  CreateScenarioSessionRequestSchema,
  CursorPageSchema,
  DailyMissionResponseSchema,
  DueReviewResponseSchema,
  EntitlementsResponseSchema,
  ExpressionNormalizationSchema,
  FeedbackRatingRequestSchema,
  IdempotencyKeySchema,
  LearnerSettingsResponseSchema,
  NormalizedUtteranceSchema,
  OnboardingRequestSchema,
  OnboardingResponseSchema,
  ProgressSummaryResponseSchema,
  RealtimeCallRequestSchema,
  RealtimeCallResponseSchema,
  RetryAssessmentSchema,
  RetryAttemptRequestSchema,
  ReviewResultRequestSchema,
  ScenarioRecommendationsResponseSchema,
  ScenarioVocabularyResponseSchema,
  ScenarioSessionResponseSchema,
  SessionAnalysisSchema,
  SessionCommandRequestSchema,
  SessionFeedbackResponseSchema,
  SessionUsageRequestSchema,
  SubmitUtteranceRequestSchema,
  SubmitUtteranceResponseSchema,
} from "./schemas.js";

export function generateOpenApiDocument(): Record<string, unknown> {
  const registry = new OpenAPIRegistry();

  // AI output schemas are components rather than routes: they validate provider
  // responses, not HTTP traffic, but downstream tooling still needs their shape.
  registry.register("SessionAnalysis", SessionAnalysisSchema);
  registry.register("RetryAssessment", RetryAssessmentSchema);
  registry.register("BaselineAssessment", BaselineAssessmentSchema);
  registry.register("ExpressionNormalization", ExpressionNormalizationSchema);
  registry.register("CursorPage", CursorPageSchema);
  registry.register("IdempotencyKey", IdempotencyKeySchema);
  registry.register("NormalizedUtterance", NormalizedUtteranceSchema);

  const errorResponse = {
    description: "Normalized API error",
    content: { "application/json": { schema: ApiErrorSchema } },
  };

  const json = (schema: ZodType) => ({
    content: { "application/json": { schema } },
  });

  const body = (schema: ZodType) => ({ body: json(schema) });
  const idempotencyHeaders = () =>
    z.object({ "Idempotency-Key": IdempotencyKeySchema });
  const mutationRequest = (schema?: ZodType) => ({
    headers: idempotencyHeaders(),
    ...(schema === undefined ? {} : body(schema)),
  });

  const ok = (description: string, schema: ZodType) => ({
    200: { description, ...json(schema) },
    400: errorResponse,
    401: errorResponse,
  });

  const created = (description: string, schema: ZodType) => ({
    201: { description, ...json(schema) },
    400: errorResponse,
    401: errorResponse,
  });

  registry.registerPath({
    method: "get",
    path: "/v1/scenarios/{scenarioKey}/vocabulary",
    summary: "Authored vocabulary for the active Scenario version",
    request: { params: z.object({ scenarioKey: z.string() }) },
    responses: ok(
      "Scenario vocabulary in practice order",
      ScenarioVocabularyResponseSchema,
    ),
  });

  const accepted = (description: string) => ({
    202: { description },
    400: errorResponse,
    401: errorResponse,
  });

  const noContent = (description: string) => ({
    204: { description },
    400: errorResponse,
    401: errorResponse,
  });

  registry.registerPath({
    method: "post",
    path: "/v1/onboarding",
    summary: "Complete learner setup",
    request: mutationRequest(OnboardingRequestSchema),
    responses: created("Learner profile created", OnboardingResponseSchema),
  });

  registry.registerPath({
    method: "get",
    path: "/v1/settings",
    summary: "Get learner settings and onboarding status",
    responses: ok("Learner settings", LearnerSettingsResponseSchema),
  });

  registry.registerPath({
    method: "post",
    path: "/v1/baseline-sessions",
    summary: "Record a baseline speaking sample",
    request: mutationRequest(BaselineSessionRequestSchema),
    responses: created("Baseline assessment", BaselineAssessmentSchema),
  });

  registry.registerPath({
    method: "get",
    path: "/v1/daily-missions/today",
    summary: "Get or create today's Daily Mission",
    responses: ok(
      "One mission for the learner's local date",
      DailyMissionResponseSchema,
    ),
  });

  registry.registerPath({
    method: "get",
    path: "/v1/scenarios/recommendations",
    summary: "Ranked Scenario recommendations",
    request: { query: paginationQuery() },
    responses: ok("Ranked scenarios", ScenarioRecommendationsResponseSchema),
  });

  registry.registerPath({
    method: "post",
    path: "/v1/scenario-sessions",
    summary: "Create a Scenario session",
    request: mutationRequest(CreateScenarioSessionRequestSchema),
    responses: created("Created", ScenarioSessionResponseSchema),
  });

  registry.registerPath({
    method: "get",
    path: "/v1/scenario-sessions/{sessionId}",
    summary: "Read Scenario session state",
    request: { params: pathId("sessionId") },
    responses: {
      ...ok("Session state", ScenarioSessionResponseSchema),
      404: errorResponse,
    },
  });

  registry.registerPath({
    method: "post",
    path: "/v1/scenario-sessions/{sessionId}/commands/{command}",
    summary: "Apply a session state-machine command",
    request: {
      params: z.object({
        sessionId: z.string().uuid(),
        command: SessionCommandRequestSchema.shape.command,
      }),
      headers: idempotencyHeaders(),
    },
    responses: {
      ...ok("New session state", ScenarioSessionResponseSchema),
      409: errorResponse,
    },
  });

  registry.registerPath({
    method: "post",
    path: "/v1/scenario-sessions/{sessionId}/realtime-call",
    summary: "Initialize a provider-neutral Realtime WebRTC call",
    request: {
      params: pathId("sessionId"),
      ...mutationRequest(RealtimeCallRequestSchema),
    },
    responses: {
      ...ok("SDP answer", RealtimeCallResponseSchema),
      403: errorResponse,
      429: errorResponse,
    },
  });

  registry.registerPath({
    method: "post",
    path: "/v1/scenario-sessions/{sessionId}/utterances",
    summary: "Submit a finalized utterance for server-side classification",
    request: {
      params: pathId("sessionId"),
      ...mutationRequest(SubmitUtteranceRequestSchema),
    },
    responses: created("Classified utterance", SubmitUtteranceResponseSchema),
  });

  registry.registerPath({
    method: "post",
    path: "/v1/scenario-sessions/{sessionId}/usage",
    summary: "Advisory usage heartbeat",
    request: {
      params: pathId("sessionId"),
      ...mutationRequest(SessionUsageRequestSchema),
    },
    responses: accepted("Heartbeat accepted; advisory only"),
  });

  registry.registerPath({
    method: "get",
    path: "/v1/scenario-sessions/{sessionId}/feedback",
    summary: "Read focused post-session feedback",
    request: { params: pathId("sessionId") },
    responses: {
      ...ok("Ranked feedback and retry task", SessionFeedbackResponseSchema),
      404: errorResponse,
    },
  });

  registry.registerPath({
    method: "post",
    path: "/v1/scenario-sessions/{sessionId}/retry-attempts",
    summary: "Submit a spoken retry attempt",
    request: {
      params: pathId("sessionId"),
      ...mutationRequest(RetryAttemptRequestSchema),
    },
    responses: created("Retry assessment", RetryAssessmentSchema),
  });

  registry.registerPath({
    method: "post",
    path: "/v1/feedback/{feedbackItemId}/rating",
    summary: "Rate feedback",
    request: {
      params: pathId("feedbackItemId"),
      ...mutationRequest(FeedbackRatingRequestSchema),
    },
    responses: noContent("Recorded"),
  });

  registry.registerPath({
    method: "get",
    path: "/v1/review-items/due",
    summary: "Bounded due-review queue",
    responses: ok("At most twelve due items", DueReviewResponseSchema),
  });

  registry.registerPath({
    method: "post",
    path: "/v1/review-items/{reviewItemId}/attempts",
    summary: "Record review result",
    request: {
      params: pathId("reviewItemId"),
      ...mutationRequest(ReviewResultRequestSchema),
    },
    responses: noContent("Recorded"),
  });

  registry.registerPath({
    method: "get",
    path: "/v1/progress/summary",
    summary: "Progress summary in bands, never raw scores",
    responses: ok("Progress summary", ProgressSummaryResponseSchema),
  });

  registry.registerPath({
    method: "get",
    path: "/v1/entitlements",
    summary: "Current entitlement window",
    responses: ok("Entitlements", EntitlementsResponseSchema),
  });

  const generator = new OpenApiGeneratorV3(registry.definitions);
  return generator.generateDocument({
    openapi: "3.0.3",
    info: { title: "AI Tutor API", version: "0.1.0" },
    servers: [{ url: "https://api.example.invalid" }],
  }) as unknown as Record<string, unknown>;
}

function pathId(name: string) {
  return z.object({ [name]: z.string().uuid() });
}

function paginationQuery() {
  return z.object({
    cursor: z.string().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  });
}

export function stableJson(value: unknown): string {
  return JSON.stringify(sortValue(value), null, 2) + "\n";
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, nested]) => [key, sortValue(nested)]),
    );
  }
  return value;
}
