import { describe, expect, it } from "vitest";
import { FakeLearningClient } from "./learning-client";

describe("deterministic fake learning loop", () => {
  it("reflects a completed speaking session in review and progress", async () => {
    const client = new FakeLearningClient();
    await client.submitBaseline(120);
    const sessionId = await client.createSession("housing.apartment_viewing");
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
});
