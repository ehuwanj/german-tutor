import { describe, expect, it } from "vitest";
import {
  createSessionState,
  initialSessionState,
  sessionReducer,
} from "./session-machine";

describe("finish gate honours the scenario minimum", () => {
  // Both authored scenarios require 5 meaningful spoken turns. A hard-coded 4 in
  // the UI enables "finish" one turn early, and the server then rejects
  // complete_roleplay with insufficient_spoken_turns.
  it("does not enable finish before the scenario's own minimum", () => {
    let state = createSessionState({ minSpokenTurns: 5 });
    for (let i = 0; i < 4; i++) {
      state = sessionReducer(state, {
        type: "SUBMIT_SPEECH",
        transcript: `Turn ${i}`,
      });
    }
    expect(state.spokenTurns).toBe(4);
    expect(state.canFinish).toBe(false);

    state = sessionReducer(state, {
      type: "SUBMIT_SPEECH",
      transcript: "Turn 5",
    });
    expect(state.canFinish).toBe(true);
  });

  it("adopts the server's authoritative turn count over the local tally", () => {
    // docs/13 §2: the server classifies finalized speech. A client tally is a
    // provisional display value only.
    let state = createSessionState({ minSpokenTurns: 5 });
    state = sessionReducer(state, {
      type: "SUBMIT_SPEECH",
      transcript: "eins",
    });
    expect(state.canFinish).toBe(false);

    state = sessionReducer(state, {
      type: "SERVER_TURN_COUNT",
      meaningfulSpokenTurns: 5,
    });
    expect(state.spokenTurns).toBe(5);
    expect(state.canFinish).toBe(true);
  });

  it("lets the server revoke a turn the client optimistically counted", () => {
    // A noise-classified utterance must be able to reduce the count.
    let state = createSessionState({ minSpokenTurns: 2 });
    state = sessionReducer(state, { type: "SUBMIT_SPEECH", transcript: "a" });
    state = sessionReducer(state, { type: "SUBMIT_SPEECH", transcript: "b" });
    expect(state.canFinish).toBe(true);

    state = sessionReducer(state, {
      type: "SERVER_TURN_COUNT",
      meaningfulSpokenTurns: 1,
    });
    expect(state.canFinish).toBe(false);
  });
});

describe("interruption preserves learner progress", () => {
  it("keeps counted turns across a network loss and recovery", () => {
    let state = createSessionState({ minSpokenTurns: 5 });
    state = sessionReducer(state, {
      type: "SUBMIT_SPEECH",
      transcript: "eins",
    });
    state = sessionReducer(state, {
      type: "SUBMIT_SPEECH",
      transcript: "zwei",
    });

    state = sessionReducer(state, { type: "NETWORK_LOST" });
    expect(state.voice).toBe("reconnecting");
    expect(state.spokenTurns).toBe(2);

    state = sessionReducer(state, { type: "RETRY" });
    expect(state.voice).toBe("ready");
    // Speaking already done must never be discarded by a transport problem.
    expect(state.spokenTurns).toBe(2);
    expect(state.transcript).toHaveLength(2);
  });

  it("keeps the transcript across a failure", () => {
    let state = createSessionState({ minSpokenTurns: 5 });
    state = sessionReducer(state, {
      type: "SUBMIT_SPEECH",
      transcript: "eins",
    });
    state = sessionReducer(state, { type: "FAILED" });
    expect(state.voice).toBe("error");
    expect(state.spokenTurns).toBe(1);
  });
});

describe("transient controls", () => {
  it("pauses and resumes without losing progress", () => {
    let state = createSessionState({ minSpokenTurns: 2 });
    state = sessionReducer(state, {
      type: "SUBMIT_SPEECH",
      transcript: "eins",
    });
    state = sessionReducer(state, { type: "PAUSE" });
    expect(state.voice).toBe("paused");
    state = sessionReducer(state, { type: "RESUME" });
    expect(state.voice).toBe("ready");
    expect(state.spokenTurns).toBe(1);
  });

  it("cancels listening without recording a turn", () => {
    let state = sessionReducer(createSessionState(), {
      type: "START_LISTENING",
    });
    expect(state.voice).toBe("listening");
    state = sessionReducer(state, { type: "CANCEL_LISTENING" });
    expect(state.voice).toBe("ready");
    expect(state.spokenTurns).toBe(0);
  });

  it("moves through the tutor's turn back to ready", () => {
    let state = sessionReducer(createSessionState(), {
      type: "AI_RESPONDED",
      transcript: "Guten Tag",
    });
    expect(state.voice).toBe("ai_speaking");
    expect(state.transcript.at(-1)).toContain("Guten Tag");
    state = sessionReducer(state, { type: "AI_FINISHED" });
    expect(state.voice).toBe("ready");
  });

  it("toggles captions", () => {
    const on = createSessionState();
    expect(on.captions).toBe(true);
    expect(sessionReducer(on, { type: "TOGGLE_CAPTIONS" }).captions).toBe(
      false,
    );
  });

  it("resets to a fresh session for a new Scenario minimum", () => {
    let state = createSessionState({ minSpokenTurns: 5 });
    state = sessionReducer(state, {
      type: "SUBMIT_SPEECH",
      transcript: "eins",
    });
    state = sessionReducer(state, { type: "RESET", minSpokenTurns: 3 });
    expect(state).toMatchObject({
      spokenTurns: 0,
      transcript: [],
      minSpokenTurns: 3,
      canFinish: false,
    });
  });
});

describe("voice session reducer", () => {
  it("counts only speech toward completion", () => {
    let state = sessionReducer(initialSessionState, {
      type: "SUBMIT_TEXT",
      transcript: "Hallo",
    });
    expect(state).toMatchObject({
      spokenTurns: 0,
      typedTurns: 1,
      canFinish: false,
    });
    // Five speech turns, matching the default minimum. The typed turn must not
    // contribute (ADR 002).
    for (let i = 0; i < 5; i++)
      state = sessionReducer(state, {
        type: "SUBMIT_SPEECH",
        transcript: `Turn ${i}`,
      });
    expect(state).toMatchObject({
      spokenTurns: 5,
      typedTurns: 1,
      canFinish: true,
    });
  });

  it("caps the evidence-bearing hint ladder at three", () => {
    let state = initialSessionState;
    for (let i = 0; i < 5; i++)
      state = sessionReducer(state, { type: "NEXT_HINT" });
    expect(state.hintLevel).toBe(3);
  });

  it("makes interruption and recovery explicit", () => {
    const reconnecting = sessionReducer(initialSessionState, {
      type: "NETWORK_LOST",
    });
    expect(reconnecting.voice).toBe("reconnecting");
    expect(sessionReducer(reconnecting, { type: "FAILED" }).voice).toBe(
      "error",
    );
    expect(sessionReducer(reconnecting, { type: "RETRY" }).voice).toBe("ready");
  });
});
