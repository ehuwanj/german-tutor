import { describe, expect, it } from "vitest";
import {
  LEARNING_RULES_VERSION,
  learningRulesV1,
} from "../src/rules/config.js";

describe("learningRulesV1", () => {
  it("declares version 1", () => {
    expect(LEARNING_RULES_VERSION).toBe(1);
    expect(learningRulesV1.version).toBe(1);
  });

  it("is deeply frozen so no caller can mutate a shared constant", () => {
    expect(Object.isFrozen(learningRulesV1)).toBe(true);
    expect(Object.isFrozen(learningRulesV1.utterance)).toBe(true);
    expect(Object.isFrozen(learningRulesV1.review.intervalDays)).toBe(true);
    expect(() => {
      (
        learningRulesV1.utterance as { noiseMaxSpeechMs: number }
      ).noiseMaxSpeechMs = 999;
    }).toThrow(TypeError);
    expect(learningRulesV1.utterance.noiseMaxSpeechMs).toBe(400);
  });

  it("carries the doc-13 §2 utterance thresholds", () => {
    expect(learningRulesV1.utterance).toMatchObject({
      noiseMaxSpeechMs: 400,
      minimalMinSpeechMs: 400,
      meaningfulMinSpeechMs: 1200,
      meaningfulMinContentTokens: 3,
      substantiveMinSpeechMs: 4000,
      substantiveMinContentTokens: 12,
      perUtteranceCapMs: 90_000,
      unreliableAsrConfidenceBelow: 0.45,
      noiseUtterancesBeforeQualitySignal: 6,
    });
    expect(learningRulesV1.utterance.fillerOnlyTokens).toContain("ähm");
    expect(learningRulesV1.utterance.fillerOnlyTokens).toContain("genau");
  });

  it("carries the doc-13 §3 mastery constants", () => {
    expect(learningRulesV1.mastery).toMatchObject({
      masteryMin: 0.02,
      masteryMax: 0.98,
      confidenceMax: 0.95,
      alphaBase: 0.1,
      alphaConfidenceSpan: 0.3,
      confidenceGainPerEvidence: 0.12,
      dependentEvidenceFactor: 0.4,
      independenceTurnGap: 3,
      decayIntervalDays: 14,
      decayFactor: 0.9,
      decayConfidenceFloor: 0.15,
      trendWindowDays: 14,
      trendDelta: 0.05,
      displayMinConfidence: 0.4,
      displayMinEvidenceCount: 3,
    });
    expect(
      learningRulesV1.mastery.evidenceWeights.spoken_unassisted_success,
    ).toBe(1);
    expect(learningRulesV1.mastery.hintedSuccessWeights).toEqual({
      1: 0.6,
      2: 0.35,
      3: 0.15,
    });
    expect(learningRulesV1.mastery.spokenErrorWeights).toEqual({
      highConfidence: -0.8,
      mediumConfidence: -0.3,
      lowConfidence: 0,
    });
    expect(learningRulesV1.mastery.difficultyFactors).toEqual({
      easy: 0.85,
      standard: 1,
      hard: 1.15,
    });
    expect(learningRulesV1.mastery.bandThresholds).toEqual({
      developing: 0.35,
      mostlyReliable: 0.6,
      reliable: 0.8,
    });
  });

  it("carries the doc-13 §5 error-pattern constants", () => {
    expect(learningRulesV1.errorPatterns).toMatchObject({
      qualifyingMinConfidence: 0.7,
      activationMinOccurrences: 2,
      activationMinDistinctSessions: 2,
      activationWindowDays: 30,
      improvingMinSuccesses: 2,
      improvingQuietDays: 7,
      resolvedMinSuccesses: 2,
      resolvedMinDistinctSessions: 2,
      resolvedQuietDays: 21,
      highPriorityMinOccurrences: 3,
      lowPriorityMeanConfidenceBelow: 0.8,
      stalePriorityDays: 60,
      normalizedKeyMaxLength: 120,
      disputeSuppressionRatio: 0.5,
    });
    expect(learningRulesV1.errorPatterns.nonQualifyingCategories).toContain(
      "comprehension.breakdown",
    );
  });

  it("carries the doc-13 §7 review ladder and queue weights", () => {
    expect(learningRulesV1.review.intervalDays).toEqual([0, 1, 3, 7, 14, 30]);
    expect(learningRulesV1.review.jitterRatio).toBe(0.2);
    expect(learningRulesV1.review.hintedIntervalFactor).toBe(0.6);
    expect(learningRulesV1.review.failureIndexDrop).toBe(2);
    expect(learningRulesV1.review.retireAfterConsecutiveSuccesses).toBe(2);
    expect(learningRulesV1.review.dailyQueueLimit).toBe(12);
    expect(sum(Object.values(learningRulesV1.review.queueWeights))).toBeCloseTo(
      1,
      10,
    );
  });

  it("carries the doc-13 §8 recommendation weights verbatim", () => {
    const { positive, penalties } = learningRulesV1.recommendation.weights;
    expect(positive).toEqual({
      goalRelevance: 0.3,
      dueTargetCoverage: 0.25,
      weaknessPriority: 0.2,
      productionNeed: 0.1,
      novelty: 0.1,
    });
    expect(penalties).toEqual({
      repetitionPenalty: 0.15,
      difficultyMismatch: 0.2,
      durationMismatch: 0.1,
    });
    // docs/13 §8 does not normalize the positive mass to 1.0; scoring is a
    // relative ranking, so 0.95 is the documented maximum positive total.
    expect(sum(Object.values(positive))).toBeCloseTo(0.95, 10);
  });

  it("carries §9 mission and §10 feedback constants", () => {
    expect(learningRulesV1.mission).toMatchObject({
      resumeWindowHours: 48,
      longInactivityDays: 8,
      shortInactivityMinDays: 3,
      reviewQueueTriggerCount: 5,
      recentSessionWindowHours: 48,
      minDurationMinutes: 5,
      maxDurationMinutes: 10,
      dismissalsBeforeShortening: 2,
      shortenedDurationFloorMinutes: 2,
    });
    expect(learningRulesV1.feedback).toMatchObject({
      maxItems: 3,
      maxItemsMicroSpeaking: 1,
      suppressBelowConfidence: 0.6,
      nagSuppressionSessions: 2,
    });
    expect(sum(Object.values(learningRulesV1.feedback.weights))).toBeCloseTo(
      1,
      10,
    );
    expect(learningRulesV1.feedback.communicationImpactScores).toEqual({
      blocked: 1,
      hindered: 0.6,
      cosmetic: 0.2,
    });
  });

  it("shares one priority-score table between review and recommendation scoring", () => {
    expect(learningRulesV1.priorityScores).toEqual({
      high: 1,
      medium: 0.6,
      low: 0.3,
    });
  });
});

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
