import { describe, expect, it } from "vitest";
import {
  RealtimeCallRequestSchema,
  RetryAssessmentSchema,
  SessionAnalysisSchema,
  generateOpenApiDocument,
  stableJson,
} from "../src/index.js";

describe("runtime contracts", () => {
  it("rejects an empty SDP offer", () =>
    expect(RealtimeCallRequestSchema.safeParse({ sdpOffer: "" }).success).toBe(
      false,
    ));
  it("enforces structured output bounds", () =>
    expect(
      RetryAssessmentSchema.safeParse({
        schemaVersion: 1,
        producedTarget: true,
        hintLevelUsed: 0,
        correctnessDe: "correct",
        matchedElements: [],
        shortFeedbackZh: "x".repeat(121),
        confidence: 1,
      }).success,
    ).toBe(false));
  it("rejects excessive feedback", () => {
    const result = SessionAnalysisSchema.safeParse({
      schemaVersion: 1,
      taskSuccess: "full",
      satisfiedSemanticChecks: [],
      strength: {
        skillKey: null,
        quoteDe: "Gut",
        explanation: "好",
        sourceTurnIndex: 0,
      },
      errorOccurrences: [],
      feedbackItems: Array.from({ length: 4 }, () => ({})),
      expressionCandidates: [],
      skillEvidence: [],
      retryTask: {
        targetSkillKey: null,
        targetExpressionKey: null,
        promptZh: "说",
        expectedElementsDe: [],
      },
      comprehensibility: "clear",
      audioQualityObserved: "ok",
      overallConfidence: 1,
      notes: null,
    });
    expect(result.success).toBe(false);
  });
});

describe("OpenAPI generation", () => {
  it("is deterministic and contains the realtime route", () => {
    const first = stableJson(generateOpenApiDocument());
    const second = stableJson(generateOpenApiDocument());
    expect(first).toBe(second);
    expect(first).toContain("/v1/scenario-sessions/{sessionId}/realtime-call");
  });
});
