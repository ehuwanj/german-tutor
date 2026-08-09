import { describe, expect, it } from "vitest";
import {
  ALL_UTTERANCE_CLASSES,
  classifyUtterance,
  countContentTokens,
  meaningfulSpeakingSeconds,
  type ClassifierInput,
} from "../src/rules/utterance.js";

function input(overrides: Partial<ClassifierInput> = {}): ClassifierInput {
  return {
    role: "learner",
    modality: "speech",
    transcript: "Ich möchte einen Termin verschieben",
    speechMs: 2000,
    sourceTrust: "client_relayed",
    ...overrides,
  };
}

describe("countContentTokens", () => {
  it("ignores punctuation and standalone filler tokens", () => {
    expect(countContentTokens("Ähm, ja, also ... genau!")).toBe(0);
    expect(countContentTokens("Ähm, ich warte auf den Bus.")).toBe(5);
  });

  it("keeps a filler-shaped token when it is part of a longer word", () => {
    expect(countContentTokens("Jacke okay Genauigkeit")).toBe(2);
  });

  it("treats an empty or whitespace transcript as zero tokens", () => {
    expect(countContentTokens("")).toBe(0);
    expect(countContentTokens("   \n\t ")).toBe(0);
  });
});

describe("classifyUtterance", () => {
  it("classifies a short burst as noise", () => {
    expect(classifyUtterance(input({ speechMs: 399 })).class).toBe("noise");
  });

  it("classifies a filler-only utterance as noise regardless of duration", () => {
    expect(
      classifyUtterance(input({ speechMs: 8000, transcript: "ähm ähm ja" }))
        .class,
    ).toBe("noise");
  });

  it("classifies a long detailed turn as substantive", () => {
    const result = classifyUtterance(
      input({
        speechMs: 6000,
        transcript:
          "Am Wochenende war ich mit meiner Familie im Park und wir haben dort lange gesprochen",
      }),
    );
    expect(result.class).toBe("substantive");
    expect(result.countsTowardTurnMinimum).toBe(true);
    expect(result.isLongAnswerEvidence).toBe(true);
  });

  it("classifies a normal turn as meaningful", () => {
    const result = classifyUtterance(input({ speechMs: 2000 }));
    expect(result.class).toBe("meaningful");
    expect(result.countsTowardTurnMinimum).toBe(true);
    expect(result.isLongAnswerEvidence).toBe(false);
    expect(result.evidenceWeightFactor).toBe(1);
  });

  it("classifies a two-token answer as minimal, not counted toward the turn minimum", () => {
    const result = classifyUtterance(
      input({ speechMs: 1500, transcript: "Nächsten Dienstag" }),
    );
    expect(result.class).toBe("minimal");
    expect(result.countsTowardTurnMinimum).toBe(false);
    expect(result.evidenceEligible).toBe(true);
    expect(result.evidenceWeightFactor).toBe(0.5);
  });

  // This is the gap Codex's ordered-evaluation fix closed: 800 ms with 5 content
  // tokens matched none of the original four predicates.
  it("classifies a fast multi-token utterance as minimal rather than falling through", () => {
    const result = classifyUtterance(
      input({ speechMs: 800, transcript: "Ich warte auf den Bus" }),
    );
    expect(result.class).toBe("minimal");
    expect(result.countsTowardSpeakingTime).toBe(true);
  });

  it("assigns exactly one class for every duration/token combination in the grid", () => {
    for (let speechMs = 0; speechMs <= 6000; speechMs += 100) {
      for (let tokens = 0; tokens <= 15; tokens++) {
        const transcript = Array.from(
          { length: tokens },
          (_, i) => `wort${i}`,
        ).join(" ");
        const result = classifyUtterance(input({ speechMs, transcript }));
        expect(ALL_UTTERANCE_CLASSES).toContain(result.class);
      }
    }
  });

  it("never counts text modality toward the turn minimum or spoken evidence", () => {
    const result = classifyUtterance(
      input({
        modality: "text",
        speechMs: 0,
        transcript: "Ich interessiere mich für die Wohnung",
      }),
    );
    expect(result.countsTowardTurnMinimum).toBe(false);
    expect(result.allowsSpokenEvidence).toBe(false);
    expect(result.countsTowardSpeakingTime).toBe(false);
  });

  it("allows spoken evidence for speech modality", () => {
    expect(classifyUtterance(input()).allowsSpokenEvidence).toBe(true);
  });

  it("keeps a low-ASR-confidence turn countable but not evidence eligible", () => {
    const result = classifyUtterance(input({ asrConfidence: 0.44 }));
    expect(result.class).toBe("meaningful");
    expect(result.countsTowardTurnMinimum).toBe(true);
    expect(result.evidenceEligible).toBe(false);
  });

  it("keeps evidence eligibility at the confidence boundary", () => {
    expect(
      classifyUtterance(input({ asrConfidence: 0.45 })).evidenceEligible,
    ).toBe(true);
  });

  it("subtracts tutor-audio overlap before classifying", () => {
    const result = classifyUtterance(
      input({ speechMs: 1500, overlappedTutorAudioMs: 500 }),
    );
    expect(result.effectiveSpeechMs).toBe(1000);
    expect(result.class).toBe("minimal");
  });

  it("caps a single utterance at 90 seconds and flags it", () => {
    const result = classifyUtterance(input({ speechMs: 120_000 }));
    expect(result.cappedSpeechMs).toBe(90_000);
    expect(result.exceedsPerUtteranceCap).toBe(true);
  });

  it("does not flag an utterance at exactly the cap", () => {
    expect(
      classifyUtterance(input({ speechMs: 90_000 })).exceedsPerUtteranceCap,
    ).toBe(false);
  });

  it("preserves the declared source trust without upgrading it", () => {
    expect(classifyUtterance(input()).sourceTrust).toBe("client_relayed");
    expect(
      classifyUtterance(input({ sourceTrust: "provider_attested" }))
        .sourceTrust,
    ).toBe("provider_attested");
  });

  it("classifies a retry attempt normally but excludes it from the roleplay turn count", () => {
    const result = classifyUtterance(input({ isRetryAttempt: true }));
    expect(result.class).toBe("meaningful");
    expect(result.countsTowardTurnMinimum).toBe(false);
  });

  it("never counts a tutor turn as learner evidence or speaking time", () => {
    const result = classifyUtterance(input({ role: "tutor" }));
    expect(result.countsTowardTurnMinimum).toBe(false);
    expect(result.countsTowardSpeakingTime).toBe(false);
    expect(result.evidenceEligible).toBe(false);
  });

  it("is deterministic for identical input", () => {
    expect(classifyUtterance(input())).toEqual(classifyUtterance(input()));
  });
});

describe("meaningfulSpeakingSeconds", () => {
  it("sums capped learner speech across minimal, meaningful, and substantive turns", () => {
    const total = meaningfulSpeakingSeconds([
      classifyUtterance(input({ speechMs: 2000 })),
      classifyUtterance(
        input({ speechMs: 1500, transcript: "Nächsten Dienstag" }),
      ),
      classifyUtterance(input({ speechMs: 120_000 })),
    ]);
    expect(total).toBeCloseTo((2000 + 1500 + 90_000) / 1000, 10);
  });

  it("excludes noise, tutor audio, and text turns", () => {
    const total = meaningfulSpeakingSeconds([
      classifyUtterance(input({ speechMs: 200 })),
      classifyUtterance(input({ role: "tutor", speechMs: 5000 })),
      classifyUtterance(input({ modality: "text", speechMs: 0 })),
    ]);
    expect(total).toBe(0);
  });
});
