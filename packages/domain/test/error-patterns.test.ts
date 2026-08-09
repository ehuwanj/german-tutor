import { describe, expect, it } from "vitest";
import {
  buildNormalizedKey,
  isQualifyingOccurrence,
  normalizeCategoryForEvidence,
  resolvePatternPriority,
  resolvePatternStatus,
  isDisputeSuppressed,
  type PatternAggregate,
  type QualifyingInput,
} from "../src/rules/error-patterns.js";

const qualifying = (
  overrides: Partial<QualifyingInput> = {},
): QualifyingInput => ({
  category: "preposition.verb_collocation",
  confidence: 0.9,
  disputed: false,
  sourceUtteranceEvidenceEligible: true,
  ...overrides,
});

const aggregate = (
  overrides: Partial<PatternAggregate> = {},
): PatternAggregate => ({
  status: "candidate",
  occurrenceCount: 1,
  distinctSessionCount: 1,
  disputedCount: 0,
  recentSuccessCount: 0,
  recentSuccessSessionCount: 0,
  meanConfidence: 0.9,
  blockedObjective: false,
  skillInActiveGoalDomain: false,
  daysSinceLastOccurrence: 0,
  daysSinceFirstOccurrence: 0,
  ...overrides,
});

describe("buildNormalizedKey", () => {
  it("joins category, skill key, and the normalized corrected form", () => {
    expect(
      buildNormalizedKey({
        category: "preposition.verb_collocation",
        skillKey: "grammar.verb_preposition.warten_auf",
        correctedText: "Ich warte auf den Bus.",
      }),
    ).toBe(
      "preposition.verb_collocation|grammar.verb_preposition.warten_auf|ich warte auf den bus",
    );
  });

  it("uses the literal 'none' when no skill is attributed", () => {
    expect(
      buildNormalizedKey({
        category: "article.gender",
        correctedText: "der Tisch",
      }),
    ).toBe("article.gender|none|der tisch");
  });

  it("strips punctuation and collapses whitespace so equivalent corrections aggregate", () => {
    const a = buildNormalizedKey({
      category: "article.gender",
      correctedText: "Der  Tisch!",
    });
    const b = buildNormalizedKey({
      category: "article.gender",
      correctedText: "der tisch",
    });
    expect(a).toBe(b);
  });

  it("truncates at the documented 120-character maximum", () => {
    const key = buildNormalizedKey({
      category: "discourse.cohesion",
      correctedText: "wort ".repeat(80),
    });
    expect(key.length).toBeLessThanOrEqual(120);
  });
});

describe("normalizeCategoryForEvidence", () => {
  it("keeps a localized pronunciation claim when confidence and audio quality allow", () => {
    expect(
      normalizeCategoryForEvidence({
        category: "pronunciation.segmental",
        localizationConfidence: 0.8,
        audioQuality: "ok",
      }),
    ).toBe("pronunciation.segmental");
  });

  it("downgrades a localized claim below the confidence floor", () => {
    expect(
      normalizeCategoryForEvidence({
        category: "pronunciation.segmental",
        localizationConfidence: 0.79,
        audioQuality: "ok",
      }),
    ).toBe("pronunciation.comprehensibility");
  });

  it("downgrades a localized claim when the audio was noisy", () => {
    expect(
      normalizeCategoryForEvidence({
        category: "pronunciation.stress_or_prosody",
        localizationConfidence: 0.95,
        audioQuality: "noisy",
      }),
    ).toBe("pronunciation.comprehensibility");
  });

  it("leaves non-pronunciation categories untouched", () => {
    expect(
      normalizeCategoryForEvidence({
        category: "case.dative",
        audioQuality: "unknown",
      }),
    ).toBe("case.dative");
  });
});

describe("isQualifyingOccurrence", () => {
  it("accepts a confident, undisputed, evidence-eligible occurrence", () => {
    expect(isQualifyingOccurrence(qualifying())).toBe(true);
  });

  it("accepts exactly at the 0.70 confidence floor", () => {
    expect(isQualifyingOccurrence(qualifying({ confidence: 0.7 }))).toBe(true);
    expect(isQualifyingOccurrence(qualifying({ confidence: 0.69 }))).toBe(
      false,
    );
  });

  it("rejects disputed occurrences", () => {
    expect(isQualifyingOccurrence(qualifying({ disputed: true }))).toBe(false);
  });

  it("rejects comprehension breakdowns", () => {
    expect(
      isQualifyingOccurrence(
        qualifying({ category: "comprehension.breakdown" }),
      ),
    ).toBe(false);
  });

  it("rejects occurrences from an evidence-ineligible utterance", () => {
    expect(
      isQualifyingOccurrence(
        qualifying({ sourceUtteranceEvidenceEligible: false }),
      ),
    ).toBe(false);
  });
});

describe("resolvePatternStatus", () => {
  // Invariant 2 in docs/13 §11.
  it("keeps a single occurrence at candidate", () => {
    expect(
      resolvePatternStatus(
        aggregate({ occurrenceCount: 1, distinctSessionCount: 1 }),
      ),
    ).toBe("candidate");
  });

  // Invariant 3 in docs/13 §11.
  it("keeps two occurrences inside one session at candidate", () => {
    expect(
      resolvePatternStatus(
        aggregate({ occurrenceCount: 2, distinctSessionCount: 1 }),
      ),
    ).toBe("candidate");
  });

  it("activates on two occurrences across two sessions inside the 30-day window", () => {
    expect(
      resolvePatternStatus(
        aggregate({
          occurrenceCount: 2,
          distinctSessionCount: 2,
          daysSinceFirstOccurrence: 29,
        }),
      ),
    ).toBe("active");
  });

  it("does not activate when the two sessions fall outside the 30-day window", () => {
    expect(
      resolvePatternStatus(
        aggregate({
          occurrenceCount: 2,
          distinctSessionCount: 2,
          daysSinceFirstOccurrence: 31,
        }),
      ),
    ).toBe("candidate");
  });

  it("moves active to improving after two successes and seven quiet days", () => {
    expect(
      resolvePatternStatus(
        aggregate({
          status: "active",
          occurrenceCount: 2,
          distinctSessionCount: 2,
          recentSuccessCount: 2,
          daysSinceLastOccurrence: 7,
        }),
      ),
    ).toBe("improving");
  });

  it("keeps active while the quiet period is too short", () => {
    expect(
      resolvePatternStatus(
        aggregate({
          status: "active",
          occurrenceCount: 2,
          distinctSessionCount: 2,
          recentSuccessCount: 2,
          daysSinceLastOccurrence: 6,
        }),
      ),
    ).toBe("active");
  });

  it("resolves after two further successes across two sessions and 21 quiet days", () => {
    expect(
      resolvePatternStatus(
        aggregate({
          status: "improving",
          occurrenceCount: 2,
          distinctSessionCount: 2,
          recentSuccessCount: 4,
          recentSuccessSessionCount: 2,
          daysSinceLastOccurrence: 21,
        }),
      ),
    ).toBe("resolved");
  });

  it("reactivates any status on a new qualifying occurrence", () => {
    expect(
      resolvePatternStatus(
        aggregate({
          status: "resolved",
          occurrenceCount: 5,
          distinctSessionCount: 3,
          daysSinceFirstOccurrence: 400,
          hasNewQualifyingOccurrence: true,
        }),
      ),
    ).toBe("active");
  });

  it("forces a dispute-suppressed pattern back to candidate", () => {
    expect(
      resolvePatternStatus(
        aggregate({
          status: "active",
          occurrenceCount: 4,
          distinctSessionCount: 3,
          disputedCount: 2,
        }),
      ),
    ).toBe("candidate");
  });
});

describe("isDisputeSuppressed", () => {
  it("suppresses at or above half disputed", () => {
    expect(isDisputeSuppressed({ occurrenceCount: 4, disputedCount: 2 })).toBe(
      true,
    );
    expect(isDisputeSuppressed({ occurrenceCount: 4, disputedCount: 1 })).toBe(
      false,
    );
  });

  it("is not suppressed with no occurrences", () => {
    expect(isDisputeSuppressed({ occurrenceCount: 0, disputedCount: 0 })).toBe(
      false,
    );
  });
});

describe("resolvePatternPriority", () => {
  it("marks stale evidence low even when it recurred often", () => {
    expect(
      resolvePatternPriority(
        aggregate({ occurrenceCount: 9, daysSinceLastOccurrence: 61 }),
      ),
    ).toBe("low");
  });

  it("marks a low-confidence pattern low", () => {
    expect(resolvePatternPriority(aggregate({ meanConfidence: 0.75 }))).toBe(
      "low",
    );
  });

  it("keeps a low-confidence pattern high when it blocked an objective", () => {
    expect(
      resolvePatternPriority(
        aggregate({
          meanConfidence: 0.75,
          blockedObjective: true,
          occurrenceCount: 1,
        }),
      ),
    ).toBe("high");
  });

  it("marks three or more occurrences high", () => {
    expect(resolvePatternPriority(aggregate({ occurrenceCount: 3 }))).toBe(
      "high",
    );
  });

  it("marks an active-goal-domain skill high", () => {
    expect(
      resolvePatternPriority(aggregate({ skillInActiveGoalDomain: true })),
    ).toBe("high");
  });

  it("falls back to medium", () => {
    expect(resolvePatternPriority(aggregate())).toBe("medium");
  });
});
