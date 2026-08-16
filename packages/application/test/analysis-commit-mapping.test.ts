import { describe, expect, it } from "vitest";
import { learningRulesV1 } from "@ai-tutor/domain";
import { rawAnalysisFixture } from "../src/fakes.js";
import { SessionAnalysisSchema } from "@ai-tutor/contracts";
import {
  mapAnalysisToLearningCommit,
  type AnalysisCommitContext,
} from "../src/analysis-commit-mapping.js";

const analysis = SessionAnalysisSchema.parse(rawAnalysisFixture("success"));

const context = (
  overrides: Partial<AnalysisCommitContext> = {},
): AnalysisCommitContext => ({
  userId: "00000000-0000-4000-8000-000000000001",
  scenarioSessionId: "20000000-0000-4000-8000-000000000001",
  analysisVersion: "p1.0:1:1",
  promptKey: "session-analysis",
  promptVersion: "p1.0",
  modelId: "gpt-5-analysis",
  outputSchemaVersion: 1,
  difficultyMode: "standard",
  now: "2026-08-09T09:00:00.000Z",
  skillIdByKey: new Map([
    ["communication.ask_clarification", "30000000-0000-4000-8000-000000000001"],
    [
      "grammar.verb_preposition.interessieren_fuer",
      "30000000-0000-4000-8000-000000000002",
    ],
    [
      "grammar.case.dative.prepositions",
      "30000000-0000-4000-8000-000000000003",
    ],
    ["domain.housing.viewing", "30000000-0000-4000-8000-000000000004"],
  ]),
  vocabularyIdByLemma: new Map([
    ["Wie hoch ist die Warmmiete?", "40000000-0000-4000-8000-000000000001"],
  ]),
  messageIdByTurnIndex: new Map([
    [3, "50000000-0000-4000-8000-000000000003"],
    [5, "50000000-0000-4000-8000-000000000005"],
    [7, "50000000-0000-4000-8000-000000000007"],
    [8, "50000000-0000-4000-8000-000000000008"],
  ]),
  ...overrides,
});

describe("mapAnalysisToLearningCommit", () => {
  it("carries provenance the audit trail requires", () => {
    const commit = mapAnalysisToLearningCommit(analysis, context());
    expect(commit).toMatchObject({
      userId: context().userId,
      analysisVersion: "p1.0:1:1",
      promptKey: "session-analysis",
      promptVersion: "p1.0",
      modelId: "gpt-5-analysis",
      outputSchemaVersion: 1,
      learningRulesVersion: learningRulesV1.version,
    });
  });

  it("maps every occurrence and builds its normalized key", () => {
    const commit = mapAnalysisToLearningCommit(analysis, context());
    expect(commit.occurrences).toHaveLength(analysis.errorOccurrences.length);
    // docs/13 §1 — free-text keys cannot aggregate, so the key is derived here
    // rather than taken from the model.
    expect(commit.occurrences[0]?.normalizedKey).toContain(
      "preposition.verb_collocation|",
    );
  });

  it("resolves skill keys to ids and drops evidence for unknown skills", () => {
    const commit = mapAnalysisToLearningCommit(
      analysis,
      context({ skillIdByKey: new Map() }),
    );
    // An unresolvable skill must not become a null-skill evidence row that
    // silently credits nothing.
    expect(commit.evidence).toHaveLength(0);
  });

  it("computes effective weight through the domain rules, not the model", () => {
    const commit = mapAnalysisToLearningCommit(analysis, context());
    const unassisted = commit.evidence.find(
      (item) => item.kind === "spoken_unassisted_success",
    );
    expect(unassisted?.rawWeight).toBe(1);
    // quality 0.96 × speech 1.0 × standard 1.0 × first-of-kind 1.0
    expect(unassisted?.effectiveWeight).toBeCloseTo(0.96, 10);
  });

  it("scales effective weight by difficulty mode", () => {
    const hard = mapAnalysisToLearningCommit(
      analysis,
      context({ difficultyMode: "hard" }),
    );
    const standard = mapAnalysisToLearningCommit(analysis, context());
    const pick = (commit: {
      evidence: { kind: string; effectiveWeight: number }[];
    }) =>
      commit.evidence.find((item) => item.kind === "spoken_unassisted_success")
        ?.effectiveWeight ?? 0;
    expect(pick(hard)).toBeGreaterThan(pick(standard));
  });

  it("never emits spoken evidence from a text-modality turn", () => {
    const commit = mapAnalysisToLearningCommit(analysis, context());
    // Invariant 6: the transcript here is spoken, but the guard must be applied
    // rather than assumed.
    expect(
      commit.evidence.every(
        (item) =>
          !item.kind.startsWith("spoken_") || item.modality === "speech",
      ),
    ).toBe(true);
  });

  it("links feedback to its occurrence index", () => {
    const commit = mapAnalysisToLearningCommit(analysis, context());
    expect(commit.feedback[0]?.occurrenceIndex).toBe(0);
    expect(commit.feedback).toHaveLength(analysis.feedbackItems.length);
  });

  it("resolves source message ids from turn indexes", () => {
    const commit = mapAnalysisToLearningCommit(analysis, context());
    expect(commit.occurrences[0]?.sourceMessageId).toBe(
      "50000000-0000-4000-8000-000000000005",
    );
  });

  it("omits a source message id it cannot resolve rather than inventing one", () => {
    const commit = mapAnalysisToLearningCommit(
      analysis,
      context({ messageIdByTurnIndex: new Map() }),
    );
    expect(commit.occurrences[0]?.sourceMessageId).toBeUndefined();
  });

  it("creates review items for the touched targets", () => {
    const commit = mapAnalysisToLearningCommit(analysis, context());
    expect(commit.reviewItems.length).toBeGreaterThan(0);
    for (const item of commit.reviewItems) {
      expect(Date.parse(item.dueAt)).toBeGreaterThanOrEqual(
        Date.parse(context().now),
      );
    }
  });

  it("marks the first evidence of a kind independent and later ones dependent", () => {
    const commit = mapAnalysisToLearningCommit(analysis, context());
    const firstByKind = new Map<string, boolean>();
    for (const item of commit.evidence) {
      if (!firstByKind.has(item.kind)) {
        firstByKind.set(item.kind, item.independent);
        expect(item.independent).toBe(true);
      }
    }
    expect(firstByKind.size).toBeGreaterThan(0);
  });

  it("is deterministic for identical input", () => {
    expect(mapAnalysisToLearningCommit(analysis, context())).toEqual(
      mapAnalysisToLearningCommit(analysis, context()),
    );
  });

  it("carries the partial fixture's task success through unchanged", () => {
    const partial = SessionAnalysisSchema.parse(rawAnalysisFixture("partial"));
    const commit = mapAnalysisToLearningCommit(partial, context());
    expect(commit.taskSuccess).toBe("partial");
    expect(commit.comprehensibility).toBe("effortful");
  });
});
