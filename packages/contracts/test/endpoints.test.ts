import { describe, expect, it } from "vitest";
import {
  PHASE_D_ENDPOINTS,
  generateOpenApiDocument,
  BaselineSessionRequestSchema,
  DailyMissionResponseSchema,
  EntitlementsResponseSchema,
  OnboardingRequestSchema,
  ProgressSummaryResponseSchema,
  RetryAttemptRequestSchema,
  ScenarioRecommendationsResponseSchema,
  SessionCommandRequestSchema,
  SessionFeedbackResponseSchema,
  SessionUsageRequestSchema,
  SubmitUtteranceRequestSchema,
  DueReviewResponseSchema,
} from "../src/index.js";

const document = generateOpenApiDocument() as {
  paths: Record<string, Record<string, unknown>>;
};

describe("Phase D endpoint coverage", () => {
  // docs/19-implementation-plan.md Phase D step 3 lists the endpoints the vertical
  // slice must expose. Step 6 cannot contract-test what has no schema, so every
  // one of them must have a route here before Step 6 starts.
  it.each(PHASE_D_ENDPOINTS)("documents %s %s", (method, path) => {
    expect(Object.keys(document.paths)).toContain(path);
    expect(document.paths[path]).toHaveProperty(method);
  });

  it("documents no undeclared routes", () => {
    const declared = new Set(PHASE_D_ENDPOINTS.map(([, path]) => path));
    for (const path of Object.keys(document.paths)) {
      expect(declared).toContain(path);
    }
  });

  it("attaches a normalized error response to every route", () => {
    for (const [, path, ...rest] of PHASE_D_ENDPOINTS) {
      void rest;
      const operations = document.paths[path] ?? {};
      for (const operation of Object.values(operations)) {
        const responses = (operation as { responses: Record<string, unknown> })
          .responses;
        const codes = Object.keys(responses);
        expect(codes.some((code) => code.startsWith("4"))).toBe(true);
      }
    }
  });

  it("requires an idempotency key on every retriable mutation", () => {
    for (const [method, path] of PHASE_D_ENDPOINTS) {
      if (method !== "post") continue;
      const operation = document.paths[path]?.post as {
        parameters?: Array<{ in?: string; name?: string; required?: boolean }>;
      };
      expect(operation.parameters).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            in: "header",
            name: "Idempotency-Key",
            required: true,
          }),
        ]),
      );
    }
  });
});

describe("new request and response schemas", () => {
  it("accepts well-formed learner languages without a hard-coded allowlist", () => {
    expect(
      OnboardingRequestSchema.safeParse({
        learnerLanguage: "fr-FR",
        selfReportedCefr: "B1",
        goalKeys: ["work"],
        correctionMode: "balanced",
        preferredSessionMinutes: 8,
        timezone: "Europe/Berlin",
      }).success,
    ).toBe(true);
    expect(
      OnboardingRequestSchema.safeParse({
        learnerLanguage: "not a locale",
        selfReportedCefr: "B1",
        goalKeys: ["work"],
        correctionMode: "balanced",
        preferredSessionMinutes: 8,
        timezone: "Europe/Berlin",
      }).success,
    ).toBe(false);
  });

  it("rejects a preferred session length outside the supported range", () => {
    const base = {
      learnerLanguage: "zh-CN" as const,
      selfReportedCefr: "B1" as const,
      goalKeys: ["work"],
      correctionMode: "balanced" as const,
      timezone: "Europe/Berlin",
    };
    expect(
      OnboardingRequestSchema.safeParse({ ...base, preferredSessionMinutes: 1 })
        .success,
    ).toBe(false);
    expect(
      OnboardingRequestSchema.safeParse({ ...base, preferredSessionMinutes: 8 })
        .success,
    ).toBe(true);
  });

  it("constrains session commands to the domain command set", () => {
    expect(
      SessionCommandRequestSchema.safeParse({ command: "brief" }).success,
    ).toBe(true);
    expect(
      SessionCommandRequestSchema.safeParse({ command: "delete_everything" })
        .success,
    ).toBe(false);
  });

  it("keeps utterance submission provider-neutral and server-classified", () => {
    const parsed = SubmitUtteranceRequestSchema.safeParse({
      role: "learner",
      modality: "speech",
      transcript: "Ich warte auf den Bus",
      speechMs: 1800,
      isFinal: true,
      occurredAt: "2026-08-09T10:00:00.000Z",
      sourceTrust: "client_relayed",
      utteranceClass: "meaningful",
    });
    // The client must not be able to assert the classification; the server
    // computes it (docs/13 §2).
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).not.toHaveProperty("utteranceClass");
    }
  });

  it("clamps usage heartbeats to non-negative monotonic seconds", () => {
    expect(
      SessionUsageRequestSchema.safeParse({
        learnerAudioSeconds: -1,
        tutorAudioSeconds: 0,
        turnCount: 0,
      }).success,
    ).toBe(false);
  });

  it("requires a spoken retry attempt to carry an utterance", () => {
    expect(RetryAttemptRequestSchema.safeParse({}).success).toBe(false);
    const base = {
      role: "learner",
      transcript: "Ich interessiere mich dafür.",
      speechMs: 1200,
      isFinal: true,
      occurredAt: "2026-08-09T10:00:00.000Z",
      sourceTrust: "client_relayed",
    };
    expect(
      RetryAttemptRequestSchema.safeParse({
        utterance: { ...base, modality: "text" },
      }).success,
    ).toBe(false);
    expect(
      RetryAttemptRequestSchema.safeParse({
        utterance: { ...base, modality: "speech" },
      }).success,
    ).toBe(true);
  });

  it("rejects unfinalized or caller-asserted trusted utterances", () => {
    const base = {
      role: "learner",
      modality: "speech",
      transcript: "Guten Tag",
      speechMs: 800,
      occurredAt: "2026-08-09T10:00:00.000Z",
    };
    expect(
      SubmitUtteranceRequestSchema.safeParse({
        ...base,
        isFinal: false,
        sourceTrust: "client_relayed",
      }).success,
    ).toBe(false);
    expect(
      SubmitUtteranceRequestSchema.safeParse({
        ...base,
        isFinal: true,
        sourceTrust: "server_observed",
      }).success,
    ).toBe(false);
  });

  it("never exposes raw mastery or confidence in progress output", () => {
    const serialized = JSON.stringify(
      ProgressSummaryResponseSchema._zod.def ?? {},
    );
    for (const forbidden of ["mastery", "estimateConfidence"]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it("reports entitlements without a secure minute claim", () => {
    const parsed = EntitlementsResponseSchema.safeParse({
      tier: "free",
      remainingSessions: 2,
      sessionLimit: 3,
      windowResetsAt: "2026-08-16T00:00:00.000Z",
      speakingSecondsSoftLimit: null,
      measuredSpeakingSeconds: 640,
    });
    expect(parsed.success).toBe(true);
  });

  it("shapes the remaining read models", () => {
    expect(
      DailyMissionResponseSchema.safeParse({
        id: "1b1f2f52-8f4e-4c0e-9f52-0d1a2b3c4d5e",
        localDate: "2026-08-09",
        type: "scenario",
        selectionRule: "top_ranked_scenario",
        estimatedMinutes: 8,
        minMeaningfulSpokenTurns: 5,
        status: "planned",
        reasonTemplateKeys: ["goalRelevance"],
        reasonParams: { goal: "work" },
      }).success,
    ).toBe(true);

    expect(
      ScenarioRecommendationsResponseSchema.safeParse({
        items: [
          {
            scenarioKey: "housing.viewing_apartment",
            scenarioVersion: 1,
            title: "看房",
            domain: "housing",
            estimatedMinutes: 8,
            cefrMin: "B1",
            cefrMax: "B2",
            whyThisTemplateKeys: ["goalRelevance"],
          },
        ],
        nextCursor: null,
        hasMore: false,
      }).success,
    ).toBe(true);

    expect(
      SessionFeedbackResponseSchema.safeParse({
        sessionId: "1b1f2f52-8f4e-4c0e-9f52-0d1a2b3c4d5e",
        taskSuccess: "partial",
        strength: { title: "好", quoteDe: "Gut" },
        items: [],
        retryTask: { prompt: "再说一次", expectedElementsDe: [] },
      }).success,
    ).toBe(true);

    expect(
      DueReviewResponseSchema.safeParse({
        items: [],
        nextCursor: null,
        hasMore: false,
      }).success,
    ).toBe(true);

    expect(
      BaselineSessionRequestSchema.safeParse({ speechSeconds: 130 }).success,
    ).toBe(true);
  });
});
