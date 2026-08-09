/**
 * ScenarioSession state machine (docs/04-scenario-system.md §4, docs/13 §6).
 *
 * Explicit commands, explicit domain errors, no exceptions and no clock reads.
 * The two product invariants live here rather than in a service: a Scenario cannot
 * be reported complete without enough meaningful spoken turns (ADR 002), and a
 * session cannot close without a recorded retry outcome — the "no feedback dead
 * end" rule from docs/00 §4.
 */

import type { ScenarioSessionState, TaskSuccess, Timestamp } from "../types.js";
import { classifyUtterance, type ClassifierInput } from "./utterance.js";

export interface SessionSnapshot {
  state: ScenarioSessionState;
  meaningfulSpokenTurns: number;
  /** From the Scenario definition; carried on the session so the rule is local. */
  minMeaningfulSpokenTurns: number;
  requiredObjectivesMet: boolean;
  retryOutcomeRecorded: boolean;
  taskSuccess?: TaskSuccess;
  /** Command ids already applied, making replay a no-op. */
  appliedCommandIds: readonly string[];
  startedAt?: Timestamp;
  completedAt?: Timestamp;
}

export type SessionCommandType =
  | "brief"
  | "start_roleplay"
  | "record_turn"
  | "complete_roleplay"
  | "close_scene_at_duration_limit"
  | "begin_analysis"
  | "fail_analysis"
  | "publish_feedback"
  | "begin_retry"
  | "complete"
  | "abandon"
  | "fail_technical";

export interface SessionCommand {
  type: SessionCommandType;
  /** Stable id; a replay of the same id must not mutate state twice. */
  commandId: string;
  occurredAt: Timestamp;
  /** Only for `record_turn`; normalized input is classified inside the domain. */
  utterance?: ClassifierInput;
}

export type SessionErrorCode =
  | "invalid_transition"
  | "session_already_terminal"
  | "insufficient_spoken_turns"
  | "invalid_turn_input"
  | "retry_outcome_missing";

export interface SessionError {
  code: SessionErrorCode;
  detail: string;
}

export type SessionCommandResult =
  { ok: true; session: SessionSnapshot } | { ok: false; error: SessionError };

const TERMINAL_STATES: readonly ScenarioSessionState[] = [
  "completed",
  "abandoned",
  "failed_technical",
];

/** `analysis_failed` is recoverable: the analysis can be retried. */
export function isTerminalState(state: ScenarioSessionState): boolean {
  return TERMINAL_STATES.includes(state);
}

const TRANSITIONS: Partial<
  Record<SessionCommandType, readonly ScenarioSessionState[]>
> = {
  brief: ["created"],
  start_roleplay: ["briefed"],
  record_turn: ["roleplay_active"],
  complete_roleplay: ["roleplay_active"],
  close_scene_at_duration_limit: ["roleplay_active"],
  begin_analysis: ["roleplay_complete", "analysis_failed"],
  fail_analysis: ["analysis_pending"],
  publish_feedback: ["analysis_pending"],
  begin_retry: ["feedback_ready"],
  complete: ["retry_active"],
};

export function applySessionCommand(
  session: SessionSnapshot,
  command: SessionCommand,
): SessionCommandResult {
  if (session.appliedCommandIds.includes(command.commandId)) {
    return { ok: true, session };
  }

  if (isTerminalState(session.state)) {
    return fail("session_already_terminal", `session is ${session.state}`);
  }

  // Abandon and technical failure are always available while the session is live.
  if (command.type === "abandon") {
    return ok(session, command, {
      state: "abandoned",
      completedAt: command.occurredAt,
    });
  }
  if (command.type === "fail_technical") {
    return ok(session, command, {
      state: "failed_technical",
      completedAt: command.occurredAt,
    });
  }

  const allowedFrom = TRANSITIONS[command.type] ?? [];
  if (!allowedFrom.includes(session.state)) {
    return fail(
      "invalid_transition",
      `cannot ${command.type} from ${session.state}`,
    );
  }

  switch (command.type) {
    case "brief":
      return ok(session, command, { state: "briefed" });

    case "start_roleplay":
      return ok(session, command, {
        state: "roleplay_active",
        startedAt: command.occurredAt,
      });

    case "record_turn":
      if (command.utterance === undefined) {
        return fail(
          "invalid_turn_input",
          "record_turn requires normalized utterance input",
        );
      }
      return ok(session, command, {
        meaningfulSpokenTurns: classifyUtterance(command.utterance)
          .countsTowardTurnMinimum
          ? session.meaningfulSpokenTurns + 1
          : session.meaningfulSpokenTurns,
      });

    case "complete_roleplay": {
      if (!canCompleteRoleplay(session)) {
        return fail(
          "insufficient_spoken_turns",
          `${session.meaningfulSpokenTurns} of ${session.minMeaningfulSpokenTurns} meaningful spoken turns`,
        );
      }
      return ok(session, command, {
        state: "roleplay_complete",
        taskSuccess: session.requiredObjectivesMet ? "full" : "partial",
      });
    }

    case "close_scene_at_duration_limit":
      if (!canCompleteRoleplay(session)) {
        return fail(
          "insufficient_spoken_turns",
          `${session.meaningfulSpokenTurns} of ${session.minMeaningfulSpokenTurns} meaningful spoken turns`,
        );
      }
      // The ceiling closes the scene with whatever was satisfied; it never claims
      // full success and never discards the speaking record (docs/13 §6.7).
      return ok(session, command, {
        state: "roleplay_complete",
        taskSuccess: session.requiredObjectivesMet ? "full" : "partial",
      });

    case "begin_analysis":
      return ok(session, command, { state: "analysis_pending" });

    case "fail_analysis":
      return ok(session, command, { state: "analysis_failed" });

    case "publish_feedback":
      return ok(session, command, { state: "feedback_ready" });

    case "begin_retry":
      return ok(session, command, { state: "retry_active" });

    case "complete": {
      if (!session.retryOutcomeRecorded) {
        return fail(
          "retry_outcome_missing",
          "a spoken retry outcome must be recorded first",
        );
      }
      return ok(session, command, {
        state: "completed",
        completedAt: command.occurredAt,
      });
    }
  }
}

/** ADR 002 — the speaking minimum is a hard gate, not a suggestion. */
export function canCompleteRoleplay(session: SessionSnapshot): boolean {
  return session.meaningfulSpokenTurns >= session.minMeaningfulSpokenTurns;
}

function ok(
  session: SessionSnapshot,
  command: SessionCommand,
  changes: Partial<SessionSnapshot>,
): SessionCommandResult {
  return {
    ok: true,
    session: {
      ...session,
      ...changes,
      appliedCommandIds: [...session.appliedCommandIds, command.commandId],
    },
  };
}

function fail(code: SessionErrorCode, detail: string): SessionCommandResult {
  return { ok: false, error: { code, detail } };
}
