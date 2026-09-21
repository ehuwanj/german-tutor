import { describe, expect, it, vi } from "vitest";
import { buildApp, type PedagogicalClosure } from "../src/app.js";
import { FakeLifecycleStore } from "../src/fake-store.js";
import type { AuthVerifier } from "../src/auth.js";

const userId = "00000000-0000-4000-8000-000000000071";
const auth: AuthVerifier = { verify: async () => ({ userId }) };
const config = {
  NODE_ENV: "test" as const,
  HOST: "127.0.0.1",
  PORT: 8080,
  LOG_LEVEL: "silent" as const,
  EXPOSE_OPENAPI: false,
  OPENAI_REALTIME_MAX_OUTPUT_TOKENS: 1024,
};

describe("Step 9 REST closure", () => {
  it("delegates feedback, spoken retry, and disputes without adding a roleplay turn", async () => {
    const store = new FakeLifecycleStore();
    const session = await store.createSession(
      userId,
      "housing.viewing_apartment",
    );
    const feedbackId = "00000000-0000-4000-8000-000000000072";
    const rate = vi.fn(async () => undefined);
    const retry = vi.fn(async () => ({
      assessment: {
        schemaVersion: 1 as const,
        producedTarget: true,
        hintLevelUsed: 0,
        correctnessDe: "correct" as const,
        matchedElements: ["interessiere mich"],
        shortFeedbackZh: "很好。",
        confidence: 0.95,
      },
    }));
    const closure: PedagogicalClosure = {
      enqueue: async () => undefined,
      feedback: async () => ({
        sessionId: session.id,
        taskSuccess: "full",
        strength: { title: "表达清楚", quoteDe: "Guten Tag" },
        items: [
          {
            id: feedbackId,
            rank: 1,
            title: "介词",
            explanation: "用 für。",
            originalDe: "Ich interessiere diese Wohnung.",
            correctedDe: "Ich interessiere mich für diese Wohnung.",
            naturalAlternativeDe: "Die Wohnung gefällt mir.",
          },
        ],
        retryTask: {
          prompt: "换一个语境再说一次。",
          expectedElementsDe: ["interessiere mich für"],
        },
      }),
      retry,
      rate,
    };
    const app = buildApp({
      config,
      authVerifier: auth,
      store,
      pedagogicalClosure: closure,
    });
    const before = session.meaningfulSpokenTurns;
    const feedback = await app.inject({
      method: "GET",
      url: `/v1/scenario-sessions/${session.id}/feedback`,
      headers: { authorization: "Bearer test" },
    });
    expect(feedback.statusCode).toBe(200);
    const retryResponse = await app.inject({
      method: "POST",
      url: `/v1/scenario-sessions/${session.id}/retry-attempts`,
      headers: {
        authorization: "Bearer test",
        "idempotency-key": "retry-attempt-1",
      },
      payload: {
        utterance: {
          role: "learner",
          modality: "speech",
          transcript: "Ich interessiere mich für das Zimmer.",
          speechMs: 1800,
          isFinal: true,
          occurredAt: "2026-08-16T10:00:00.000Z",
          sourceTrust: "client_relayed",
        },
      },
    });
    expect(retryResponse.statusCode).toBe(201);
    expect(session.meaningfulSpokenTurns).toBe(before);
    const rating = await app.inject({
      method: "POST",
      url: `/v1/feedback/${feedbackId}/rating`,
      headers: {
        authorization: "Bearer test",
        "idempotency-key": "rating-attempt-1",
      },
      payload: { rating: "not_an_error" },
    });
    expect(rating.statusCode).toBe(204);
    expect(rate).toHaveBeenCalledWith(userId, feedbackId, "not_an_error");
    await app.close();
  });
});
