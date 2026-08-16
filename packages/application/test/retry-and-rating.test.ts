import { describe, expect, it } from "vitest";
import type { RetryAssessment } from "@ai-tutor/contracts";
import {
  FeedbackRatingService,
  RetryClosureService,
  retryOutcomeToEvidenceKind,
  type RetryEvidenceCommitPort,
  type FeedbackDisputePort,
} from "../src/index.js";
import type { PedagogyAnalysisProvider } from "../src/ports.js";

const USER = "00000000-0000-4000-8000-000000000001";
const SESSION = "20000000-0000-4000-8000-000000000001";

const assessment = (
  overrides: Partial<RetryAssessment> = {},
): RetryAssessment => ({
  schemaVersion: 1,
  producedTarget: true,
  hintLevelUsed: 0,
  correctnessDe: "correct",
  matchedElements: ["interessiere mich"],
  shortFeedbackZh: "很好。",
  confidence: 0.9,
  ...overrides,
});

function analysisProvider(result: RetryAssessment): PedagogyAnalysisProvider {
  return {
    analyzeSessionRaw: async () => ({}),
    analyzeSession: async () => {
      throw new Error("not used");
    },
    assessRetry: async () => result,
  };
}

function commitPort() {
  const commits: Parameters<
    RetryEvidenceCommitPort["commitRetryEvidence"]
  >[0][] = [];
  const port: RetryEvidenceCommitPort = {
    commitRetryEvidence: async (input) => {
      commits.push(input);
      return { applied: true };
    },
  };
  return { port, commits };
}

const utterance = (modality: "speech" | "text" = "speech") => ({
  role: "learner" as const,
  modality,
  transcript: "Ich interessiere mich für die Wohnung.",
  speechMs: 2200,
  isFinal: true,
  occurredAt: "2026-08-09T10:00:00.000Z",
  sourceTrust: "client_relayed" as const,
});

describe("retryOutcomeToEvidenceKind", () => {
  // docs/14 §5.1
  it("credits an unassisted correct retry as unassisted success", () => {
    expect(retryOutcomeToEvidenceKind(assessment())).toBe(
      "spoken_unassisted_success",
    );
  });

  it("credits a minor deviation as success when unassisted", () => {
    expect(
      retryOutcomeToEvidenceKind(
        assessment({ correctnessDe: "minor_deviation" }),
      ),
    ).toBe("spoken_unassisted_success");
  });

  it.each([1, 2, 3] as const)(
    "credits a hint-%i retry as hinted success",
    (hint) => {
      expect(
        retryOutcomeToEvidenceKind(assessment({ hintLevelUsed: hint })),
      ).toBe("spoken_hinted_success");
    },
  );

  it("records an incorrect retry as a spoken error", () => {
    expect(
      retryOutcomeToEvidenceKind(assessment({ correctnessDe: "incorrect" })),
    ).toBe("spoken_error");
  });

  it("records a retry that missed the target as a spoken error", () => {
    expect(
      retryOutcomeToEvidenceKind(assessment({ producedTarget: false })),
    ).toBe("spoken_error");
  });
});

describe("RetryClosureService", () => {
  it("commits evidence marked as a retry, never as a roleplay turn", async () => {
    const { port, commits } = commitPort();
    const service = new RetryClosureService(
      analysisProvider(assessment()),
      port,
    );

    const result = await service.execute({
      userId: USER,
      scenarioSessionId: SESSION,
      utterance: utterance(),
      difficultyMode: "standard",
      targetSkillId: "30000000-0000-4000-8000-000000000002",
    });

    expect(result.applied).toBe(true);
    // ADR 002 / docs/13 §2.3 — a retry is separate evidence and must not extend
    // the roleplay turn count.
    expect(commits[0]?.isRetryAttempt).toBe(true);
    expect(commits[0]?.countsTowardTurnMinimum).toBe(false);
  });

  it("computes the evidence weight from the rules, not the assessment", async () => {
    const { port, commits } = commitPort();
    await new RetryClosureService(analysisProvider(assessment()), port).execute(
      {
        userId: USER,
        scenarioSessionId: SESSION,
        utterance: utterance(),
        difficultyMode: "standard",
        targetSkillId: "30000000-0000-4000-8000-000000000002",
      },
    );
    expect(commits[0]?.rawWeight).toBe(1);
    expect(commits[0]?.effectiveWeight).toBeCloseTo(0.9, 10);
  });

  it("downgrades a hinted retry's weight", async () => {
    const { port, commits } = commitPort();
    await new RetryClosureService(
      analysisProvider(assessment({ hintLevelUsed: 2 })),
      port,
    ).execute({
      userId: USER,
      scenarioSessionId: SESSION,
      utterance: utterance(),
      difficultyMode: "standard",
      targetSkillId: "30000000-0000-4000-8000-000000000002",
    });
    expect(commits[0]?.rawWeight).toBe(0.35);
  });

  it("refuses to write spoken evidence for a typed retry", async () => {
    const { port, commits } = commitPort();
    const result = await new RetryClosureService(
      analysisProvider(assessment()),
      port,
    ).execute({
      userId: USER,
      scenarioSessionId: SESSION,
      utterance: utterance("text"),
      difficultyMode: "standard",
      targetSkillId: "30000000-0000-4000-8000-000000000002",
    });
    // Invariant 6 — a typed retry may still be assessed, but never earns spoken
    // mastery credit.
    expect(result.applied).toBe(false);
    expect(commits).toHaveLength(0);
  });

  it("returns the learner-facing assessment alongside the commit", async () => {
    const { port } = commitPort();
    const result = await new RetryClosureService(
      analysisProvider(assessment()),
      port,
    ).execute({
      userId: USER,
      scenarioSessionId: SESSION,
      utterance: utterance(),
      difficultyMode: "standard",
      targetSkillId: "30000000-0000-4000-8000-000000000002",
    });
    expect(result.assessment.shortFeedbackZh).toBe("很好。");
  });

  it("does not commit twice for a replayed attempt id", async () => {
    const { port, commits } = commitPort();
    const service = new RetryClosureService(
      analysisProvider(assessment()),
      port,
    );
    const input = {
      userId: USER,
      scenarioSessionId: SESSION,
      utterance: utterance(),
      difficultyMode: "standard" as const,
      targetSkillId: "30000000-0000-4000-8000-000000000002",
      attemptId: "attempt-1",
    };
    await service.execute(input);
    await service.execute(input);
    expect(commits).toHaveLength(1);
  });
});

describe("FeedbackRatingService", () => {
  function disputePort() {
    const rated: { feedbackItemId: string; rating: string }[] = [];
    const disputed: string[] = [];
    const port: FeedbackDisputePort = {
      rate: async (input) => {
        rated.push({
          feedbackItemId: input.feedbackItemId,
          rating: input.rating,
        });
      },
      dispute: async (input) => {
        disputed.push(input.feedbackItemId);
      },
    };
    return { port, rated, disputed };
  }

  it("records a helpful rating without touching learner state", async () => {
    const { port, rated, disputed } = disputePort();
    await new FeedbackRatingService(port).rate({
      userId: USER,
      feedbackItemId: "f1",
      rating: "helpful",
    });
    expect(rated).toEqual([{ feedbackItemId: "f1", rating: "helpful" }]);
    expect(disputed).toHaveLength(0);
  });

  it("records not_helpful without disputing the evidence", async () => {
    // "Not helpful" is a usefulness signal, not a correctness claim — it must not
    // reverse evidence (docs/13 §5.4).
    const { port, disputed } = disputePort();
    await new FeedbackRatingService(port).rate({
      userId: USER,
      feedbackItemId: "f1",
      rating: "not_helpful",
    });
    expect(disputed).toHaveLength(0);
  });

  it("triggers evidence replay only for not_an_error", async () => {
    const { port, rated, disputed } = disputePort();
    await new FeedbackRatingService(port).rate({
      userId: USER,
      feedbackItemId: "f1",
      rating: "not_an_error",
    });
    expect(rated).toEqual([{ feedbackItemId: "f1", rating: "not_an_error" }]);
    expect(disputed).toEqual(["f1"]);
  });

  it("is idempotent for a repeated dispute", async () => {
    const { port, disputed } = disputePort();
    const service = new FeedbackRatingService(port);
    const input = {
      userId: USER,
      feedbackItemId: "f1",
      rating: "not_an_error" as const,
    };
    await service.rate(input);
    await service.rate(input);
    expect(disputed).toEqual(["f1"]);
  });
});
