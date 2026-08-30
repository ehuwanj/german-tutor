import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeLearningClient, HttpLearningClient } from "./learning-client";

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.EXPO_PUBLIC_API_TOKEN;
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
    process.env.EXPO_PUBLIC_API_TOKEN = "test-token";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        userId: "00000000-0000-4000-8000-000000000001",
        estimatedCefr: "B1",
        nextStep: "baseline_speaking",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const client = new HttpLearningClient("https://api.example.test");
    await client.signIn();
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
});
