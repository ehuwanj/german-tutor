/**
 * docs/13-learning-rules.md §11 — the twelve invariants, asserted as one suite.
 *
 * The module tests already cover most of these in context; this file exists so a
 * reviewer can check the documented list directly, and so a regression shows up as
 * a named invariant failure rather than an incidental unit-test failure.
 *
 * Invariants 7 and 9 are persistence concerns (idempotent analysis replay and
 * provenance columns) and are asserted here only at the level the pure domain can
 * reach; the database-backed halves belong to Step 5.
 */

import { describe, expect, it } from "vitest";
import {
  applyEvidence,
  applySessionCommand,
  applyVocabularyAttempt,
  classifyUtterance,
  decayConfidence,
  learningRulesV1,
  masteryBand,
  rankScenarios,
  recomputeMastery,
  resolvePatternStatus,
  seedSkillState,
  shouldDisplayBand,
  type EvidenceApplication,
  type PatternAggregate,
  type ScenarioCandidate,
  type SessionSnapshot,
  type VocabularyProgress,
} from "../src/index.js";

const evidence = (
  overrides: Partial<EvidenceApplication> = {},
): EvidenceApplication => ({
  kind: "spoken_unassisted_success",
  analysisConfidence: 1,
  modality: "speech",
  difficultyMode: "standard",
  isFirstOfKindThisSession: true,
  ...overrides,
});

const session = (
  overrides: Partial<SessionSnapshot> = {},
): SessionSnapshot => ({
  state: "roleplay_active",
  meaningfulSpokenTurns: 0,
  minMeaningfulSpokenTurns: 5,
  requiredObjectivesMet: true,
  retryOutcomeRecorded: true,
  appliedCommandIds: [],
  ...overrides,
});

const pattern = (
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

const vocabulary = (
  overrides: Partial<VocabularyProgress> = {},
): VocabularyProgress => ({
  stage: "unknown",
  unassistedSuccessSessionIds: [],
  unassistedSuccessDates: [],
  consecutiveSpokenFailures: 0,
  currentHintDependencyLevel: 0,
  ...overrides,
});

const scenario = (
  overrides: Partial<ScenarioCandidate> = {},
): ScenarioCandidate => ({
  scenarioKey: "housing.viewing_apartment",
  domain: "housing",
  cefrMin: "B1",
  cefrMax: "B1",
  estimatedMinutes: 8,
  feedbackFocusSkillKeys: ["grammar.case.dative.prepositions"],
  weavableDueTargetCount: 0,
  activeGoalDomain: "housing",
  adjacentGoalDomains: [],
  activePatternPriorityBySkillKey: {},
  unassistedSuccessesLast7Days: 10,
  attemptCount: 1,
  dueTargetSampleSize: 0,
  estimatedCefr: "B1",
  preferredSessionMinutes: 8,
  ...overrides,
});

describe("invariant 1 — a session cannot complete below the meaningful-turn minimum", () => {
  it("rejects complete_roleplay and therefore never reaches completed", () => {
    const result = applySessionCommand(session({ meaningfulSpokenTurns: 4 }), {
      type: "complete_roleplay",
      commandId: "c1",
      occurredAt: "2026-08-09T10:00:00.000Z",
    });
    expect(result.ok).toBe(false);
  });
});

describe("invariant 2 — a single occurrence never yields an active pattern", () => {
  it("stays candidate", () => {
    expect(
      resolvePatternStatus(
        pattern({ occurrenceCount: 1, distinctSessionCount: 1 }),
      ),
    ).toBe("candidate");
  });
});

describe("invariant 3 — two occurrences in one session never yield an active pattern", () => {
  it("stays candidate", () => {
    expect(
      resolvePatternStatus(
        pattern({ occurrenceCount: 2, distinctSessionCount: 1 }),
      ),
    ).toBe("candidate");
  });
});

describe("invariant 4 — a disputed occurrence leaves mastery unchanged", () => {
  it("matches the mastery from before the disputed item was applied", () => {
    const seed = seedSkillState("insideBand");
    const chainBefore = [evidence(), evidence({ kind: "recognition_success" })];
    const withDisputed = [
      ...chainBefore,
      evidence({
        kind: "spoken_error",
        occurrenceConfidence: 0.95,
        disputed: true,
      }),
    ];
    expect(recomputeMastery(seed, withDisputed).mastery).toBeCloseTo(
      recomputeMastery(seed, chainBefore).mastery,
      12,
    );
  });
});

describe("invariant 5 — recognition success alone never passes recalled", () => {
  it("plateaus at understood", () => {
    let state = vocabulary();
    for (let i = 0; i < 50; i++) {
      state = applyVocabularyAttempt(state, {
        kind: "recognition_success",
        hintLevel: 0,
        sessionId: `s${i}`,
        occurredOn: "2026-08-09",
      });
    }
    expect(state.stage).toBe("understood");
  });
});

describe("invariant 6 — text never yields spoken evidence or counts toward the minimum", () => {
  it("blocks both for a long typed answer", () => {
    const result = classifyUtterance({
      role: "learner",
      modality: "text",
      transcript:
        "Ich interessiere mich sehr für diese Wohnung und hätte noch ein paar Fragen",
      speechMs: 0,
      sourceTrust: "server_observed",
    });
    expect(result.allowsSpokenEvidence).toBe(false);
    expect(result.countsTowardTurnMinimum).toBe(false);
  });
});

describe("invariant 7 — replaying a command produces no additional mutation", () => {
  it("is a no-op for a repeated command id", () => {
    const command = {
      type: "record_turn" as const,
      commandId: "turn-1",
      occurredAt: "2026-08-09T10:00:00.000Z",
      utterance: {
        role: "learner",
        modality: "speech",
        transcript: "Ich habe noch eine wichtige Frage",
        speechMs: 2_000,
        sourceTrust: "provider_attested",
      },
    } as const;
    const first = applySessionCommand(session(), command);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const replay = applySessionCommand(first.session, command);
    expect(replay).toEqual({ ok: true, session: first.session });
  });
});

describe("invariant 8 — mastery is recomputable from the evidence chain", () => {
  it("reproduces the incremental value within 1e-9", () => {
    const chain = [
      evidence(),
      evidence({ kind: "spoken_error", occurrenceConfidence: 0.85 }),
      evidence({ kind: "spoken_hinted_success", hintLevel: 1 }),
      evidence({ kind: "self_correction" }),
      evidence({ kind: "task_success" }),
    ];
    let incremental = seedSkillState("insideBand");
    for (const item of chain) incremental = applyEvidence(incremental, item);
    expect(
      recomputeMastery(seedSkillState("insideBand"), chain).mastery,
    ).toBeCloseTo(incremental.mastery, 9);
  });
});

describe("invariant 9 — every rule carries its version", () => {
  it("exposes one frozen version for provenance stamping", () => {
    expect(learningRulesV1.version).toBe(1);
    expect(Object.isFrozen(learningRulesV1)).toBe(true);
  });
});

describe("invariant 10 — the next recommendation changes after negative evidence", () => {
  it("reorders once a weak pattern becomes active on a scenario's focus skill", () => {
    const before = rankScenarios([
      scenario({ scenarioKey: "a" }),
      scenario({ scenarioKey: "b", feedbackFocusSkillKeys: ["other.skill"] }),
    ]);

    const after = rankScenarios([
      scenario({
        scenarioKey: "a",
        activePatternPriorityBySkillKey: {
          "grammar.case.dative.prepositions": "high",
        },
      }),
      scenario({ scenarioKey: "b", feedbackFocusSkillKeys: ["other.skill"] }),
    ]);

    expect(before[0]?.score).toBeCloseTo(before[1]?.score ?? NaN, 10);
    expect(after[0]?.scenarioKey).toBe("a");
    expect(after[0]?.score).toBeGreaterThan(before[0]?.score ?? 0);
  });
});

describe("invariant 11 — confidence decay never changes mastery", () => {
  it("leaves mastery identical across a long absence", () => {
    const before = {
      mastery: 0.734_5,
      estimateConfidence: 0.9,
      evidenceCount: 12,
    };
    for (const days of [14, 28, 365, 3650]) {
      expect(decayConfidence(before, days).mastery).toBe(before.mastery);
    }
  });
});

describe("invariant 12 — no band is displayed below the confidence or evidence gate", () => {
  it("hides the band on either gate alone", () => {
    expect(
      shouldDisplayBand({
        mastery: 0.9,
        estimateConfidence: 0.39,
        evidenceCount: 99,
      }),
    ).toBe(false);
    expect(
      shouldDisplayBand({
        mastery: 0.9,
        estimateConfidence: 0.95,
        evidenceCount: 2,
      }),
    ).toBe(false);
  });

  it("still computes a band for internal use when display is gated", () => {
    // The band function is pure; the gate is the caller's obligation, so both
    // must exist independently.
    expect(masteryBand(0.9)).toBe("reliable");
  });
});
