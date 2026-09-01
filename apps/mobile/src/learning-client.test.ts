import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeLearningClient, HttpLearningClient } from "./learning-client";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("deterministic fake learning loop", () => {
  it("reflects a completed speaking session in review and progress", async () => {
    const client = new FakeLearningClient();
    await client.submitBaseline(120);
    const sessionId = await client.createSession("housing.viewing_apartment");
    await client.submitSpeech(
      sessionId,
      "Ich interessiere mich für die Wohnung.",
    );
    await client.completeRoleplay(sessionId);
    expect(await client.getReviews()).toHaveLength(1);
    expect(await client.getProgress()).toMatchObject({
      completedSessions: 1,
      speakingDays: 1,
      newlyProducedExpressions: 1,
    });
  });

  it("sends the learner-selected explanation language during onboarding", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        userId: "00000000-0000-4000-8000-000000000001",
        estimatedCefr: "B1",
        nextStep: "baseline_speaking",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const client = new HttpLearningClient("https://api.example.test", "test-token");
    await client.onboard({
      goal: "daily_life",
      cefr: "B1",
      learnerLanguage: "fr-FR",
    });

    const [, init] = fetchMock.mock.calls[0]!;
    expect(JSON.parse(String(init.body))).toMatchObject({
      learnerLanguage: "fr-FR",
    });
  });

  it("exchanges Supabase credentials for a user access token", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: "user-access-token" }),
      })
      .mockResolvedValueOnce({ ok: true, status: 204 });
    vi.stubGlobal("fetch", fetchMock);
    const client = new HttpLearningClient(
      "https://api.example.test",
      "",
      undefined,
      { url: "https://project.supabase.co", anonKey: "public-anon-key" },
    );

    await client.signIn({ email: "learner@example.test", password: "secret12" });
    await client.rateFeedback("feedback-id", "helpful");

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://project.supabase.co/auth/v1/token?grant_type=password",
    );
    expect(fetchMock.mock.calls[1]?.[1]?.headers).toMatchObject({
      authorization: "Bearer user-access-token",
    });
  });

  it("accepts successful no-content API responses", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204 });
    vi.stubGlobal("fetch", fetchMock);
    const client = new HttpLearningClient("https://api.example.test", "token");

    await expect(
      client.rateFeedback("feedback-id", "helpful"),
    ).resolves.toBeUndefined();
    await expect(
      client.submitReview("review-id", "unassisted_success", "speech"),
    ).resolves.toBeUndefined();
  });

  it("waits for asynchronous cloud analysis before returning feedback", async () => {
    const sessionResponse = {
      ok: true,
      status: 200,
      json: async () => ({ state: "analysis_pending" }),
    };
    const pendingFeedback = { ok: false, status: 500 };
    const readyFeedback = {
      ok: true,
      status: 200,
      json: async () => ({
        taskSuccess: "full",
        strength: { title: "Gut nachgefragt." },
        items: [],
        retryTask: { prompt: "Frage noch einmal nach." },
      }),
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(sessionResponse)
      .mockResolvedValueOnce(sessionResponse)
      .mockResolvedValueOnce(sessionResponse)
      .mockResolvedValueOnce(pendingFeedback)
      .mockResolvedValueOnce(readyFeedback)
      .mockResolvedValueOnce(sessionResponse);
    vi.stubGlobal("fetch", fetchMock);
    const client = new HttpLearningClient("https://api.example.test", "token", {
      intervalMs: 0,
      timeoutMs: 1_000,
    });

    await expect(client.completeRoleplay("session-id")).resolves.toMatchObject({
      taskSuccess: "full",
      strength: "Gut nachgefragt.",
    });
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });
});
