import { describe, expect, it } from "vitest";
import {
  applySessionCommand,
  canCompleteRoleplay,
  isTerminalState,
  type SessionCommand,
  type SessionSnapshot,
} from "../src/rules/session.js";
import type { ScenarioSessionState } from "../src/types.js";

const snapshot = (
  overrides: Partial<SessionSnapshot> = {},
): SessionSnapshot => ({
  state: "created",
  meaningfulSpokenTurns: 0,
  minMeaningfulSpokenTurns: 5,
  requiredObjectivesMet: false,
  retryOutcomeRecorded: false,
  appliedCommandIds: [],
  ...overrides,
});

const command = (overrides: Partial<SessionCommand> = {}): SessionCommand => ({
  type: "brief",
  commandId: "cmd-1",
  occurredAt: "2026-08-09T10:00:00.000Z",
  ...overrides,
});

const meaningfulUtterance = {
  role: "learner" as const,
  modality: "speech" as const,
  transcript: "Ich habe dazu noch eine wichtige Frage",
  speechMs: 2_000,
  sourceTrust: "provider_attested" as const,
};

function expectOk(
  result: ReturnType<typeof applySessionCommand>,
): SessionSnapshot {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.session;
}

describe("happy path", () => {
  it("walks created → completed through the documented states", () => {
    let session = snapshot();
    const seen: ScenarioSessionState[] = [];

    for (const [index, type] of (
      [
        "brief",
        "start_roleplay",
        "complete_roleplay",
        "begin_analysis",
        "publish_feedback",
        "begin_retry",
        "complete",
      ] as const
    ).entries()) {
      if (type === "complete_roleplay") {
        session = {
          ...session,
          meaningfulSpokenTurns: 5,
          requiredObjectivesMet: true,
        };
      }
      if (type === "complete") {
        session = { ...session, retryOutcomeRecorded: true };
      }
      session = expectOk(
        applySessionCommand(session, command({ type, commandId: `c${index}` })),
      );
      seen.push(session.state);
    }

    expect(seen).toEqual([
      "briefed",
      "roleplay_active",
      "roleplay_complete",
      "analysis_pending",
      "feedback_ready",
      "retry_active",
      "completed",
    ]);
  });
});

describe("invalid transitions", () => {
  it("rejects a command that does not apply to the current state", () => {
    const result = applySessionCommand(
      snapshot(),
      command({ type: "complete_roleplay" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("invalid_transition");
  });

  it("rejects any command from a terminal state", () => {
    for (const state of [
      "completed",
      "abandoned",
      "failed_technical",
    ] as const) {
      const result = applySessionCommand(
        snapshot({ state }),
        command({ type: "brief" }),
      );
      expect(result.ok).toBe(false);
      if (!result.ok)
        expect(result.error.code).toBe("session_already_terminal");
    }
  });

  it("leaves the input snapshot untouched on rejection", () => {
    const before = snapshot();
    applySessionCommand(before, command({ type: "complete" }));
    expect(before).toEqual(snapshot());
  });
});

describe("speaking requirement", () => {
  // Invariant 1 in docs/13 §11.
  it("refuses to complete roleplay below the meaningful-turn minimum", () => {
    const result = applySessionCommand(
      snapshot({ state: "roleplay_active", meaningfulSpokenTurns: 4 }),
      command({ type: "complete_roleplay" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("insufficient_spoken_turns");
      expect(result.error.detail).toContain("4");
    }
  });

  it("allows completion at exactly the minimum", () => {
    const session = expectOk(
      applySessionCommand(
        snapshot({ state: "roleplay_active", meaningfulSpokenTurns: 5 }),
        command({ type: "complete_roleplay" }),
      ),
    );
    expect(session.state).toBe("roleplay_complete");
  });

  it("records partial task success when required objectives are unmet", () => {
    const session = expectOk(
      applySessionCommand(
        snapshot({
          state: "roleplay_active",
          meaningfulSpokenTurns: 6,
          requiredObjectivesMet: false,
        }),
        command({ type: "complete_roleplay" }),
      ),
    );
    expect(session.taskSuccess).toBe("partial");
  });

  it("records full task success when required objectives are met", () => {
    const session = expectOk(
      applySessionCommand(
        snapshot({
          state: "roleplay_active",
          meaningfulSpokenTurns: 6,
          requiredObjectivesMet: true,
        }),
        command({ type: "complete_roleplay" }),
      ),
    );
    expect(session.taskSuccess).toBe("full");
  });

  it("does not waive the speaking minimum at the duration ceiling", () => {
    const result = applySessionCommand(
      snapshot({ state: "roleplay_active", meaningfulSpokenTurns: 2 }),
      command({ type: "close_scene_at_duration_limit" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("insufficient_spoken_turns");
  });

  it("closes at the duration ceiling after the speaking minimum", () => {
    const result = expectOk(
      applySessionCommand(
        snapshot({ state: "roleplay_active", meaningfulSpokenTurns: 5 }),
        command({ type: "close_scene_at_duration_limit" }),
      ),
    );
    expect(result.state).toBe("roleplay_complete");
  });

  it("exposes the completion predicate for the UI", () => {
    expect(canCompleteRoleplay(snapshot({ meaningfulSpokenTurns: 4 }))).toBe(
      false,
    );
    expect(canCompleteRoleplay(snapshot({ meaningfulSpokenTurns: 5 }))).toBe(
      true,
    );
  });
});

describe("retry requirement", () => {
  it("refuses to complete before a retry outcome is recorded", () => {
    const result = applySessionCommand(
      snapshot({ state: "retry_active", retryOutcomeRecorded: false }),
      command({ type: "complete" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("retry_outcome_missing");
  });
});

describe("turn recording", () => {
  it("increments the meaningful turn count only for counting turns", () => {
    let session = snapshot({ state: "roleplay_active" });
    session = expectOk(
      applySessionCommand(
        session,
        command({
          type: "record_turn",
          utterance: meaningfulUtterance,
          commandId: "t1",
        }),
      ),
    );
    session = expectOk(
      applySessionCommand(
        session,
        command({
          type: "record_turn",
          utterance: { ...meaningfulUtterance, modality: "text", speechMs: 0 },
          commandId: "t2",
        }),
      ),
    );
    expect(session.meaningfulSpokenTurns).toBe(1);
    expect(session.state).toBe("roleplay_active");
  });

  it("rejects a turn outside active roleplay", () => {
    const result = applySessionCommand(
      snapshot({ state: "briefed" }),
      command({ type: "record_turn", utterance: meaningfulUtterance }),
    );
    expect(result.ok).toBe(false);
  });
});

describe("idempotency", () => {
  it("treats a replayed command id as a no-op", () => {
    const first = expectOk(applySessionCommand(snapshot(), command()));
    const replay = expectOk(applySessionCommand(first, command()));
    expect(replay).toEqual(first);
  });

  it("does not double-count a replayed turn", () => {
    let session = snapshot({ state: "roleplay_active" });
    const turn = command({
      type: "record_turn",
      utterance: meaningfulUtterance,
      commandId: "t1",
    });
    session = expectOk(applySessionCommand(session, turn));
    session = expectOk(applySessionCommand(session, turn));
    expect(session.meaningfulSpokenTurns).toBe(1);
  });
});

describe("terminal outcomes", () => {
  it("abandons from any live state", () => {
    const session = expectOk(
      applySessionCommand(
        snapshot({ state: "roleplay_active" }),
        command({ type: "abandon" }),
      ),
    );
    expect(session.state).toBe("abandoned");
    expect(isTerminalState(session.state)).toBe(true);
  });

  it("records a technical failure from any live state", () => {
    const session = expectOk(
      applySessionCommand(
        snapshot({ state: "briefed" }),
        command({ type: "fail_technical" }),
      ),
    );
    expect(session.state).toBe("failed_technical");
  });

  it("marks analysis failure without losing the speaking record", () => {
    const session = expectOk(
      applySessionCommand(
        snapshot({ state: "analysis_pending", meaningfulSpokenTurns: 6 }),
        command({ type: "fail_analysis" }),
      ),
    );
    expect(session.state).toBe("analysis_failed");
    expect(session.meaningfulSpokenTurns).toBe(6);
  });

  it("allows feedback to publish after a retried analysis", () => {
    const session = expectOk(
      applySessionCommand(
        snapshot({ state: "analysis_failed" }),
        command({ type: "begin_analysis" }),
      ),
    );
    expect(session.state).toBe("analysis_pending");
  });

  it("treats analysis_failed as non-terminal", () => {
    expect(isTerminalState("analysis_failed")).toBe(false);
  });
});
