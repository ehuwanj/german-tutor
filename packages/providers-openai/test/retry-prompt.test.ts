import { describe, expect, it } from "vitest";
import { renderRetryAssessmentInstructions } from "../src/index.js";

describe("renderRetryAssessmentInstructions", () => {
  it("renders the retry utterance, task, and expected elements", () => {
    const rendered = renderRetryAssessmentInstructions(
      "U={{retryUtteranceBlock}} T={{retryTaskBlock}} E={{expectedElementsBlock}}",
      {
        utterance: {
          role: "learner",
          modality: "speech",
          transcript: "Ich interessiere mich für die Wohnung.",
          speechMs: 2_000,
          isFinal: true,
          occurredAt: "2026-09-21T00:00:00.000Z",
          sourceTrust: "client_relayed",
        },
        retryTask: {
          prompt: "Zeige Interesse.",
          expectedElementsDe: ["sich interessieren"],
        },
      },
    );

    expect(rendered).toContain("Ich interessiere mich für die Wohnung.");
    expect(rendered).toContain("Zeige Interesse.");
    expect(rendered).toContain("sich interessieren");
    expect(rendered).not.toContain("{{");
  });
});
