import { describe, expect, it } from "vitest";
import { RealtimeSpeechTracker } from "./realtime-speech";
import { sessionReducer, initialSessionState } from "./session-machine";

describe("real voice evidence", () => {
  it("uses voice activity duration and ignores duplicate finalized events", () => {
    const tracker = new RealtimeSpeechTracker();
    tracker.receive({
      type: "input_audio_buffer.speech_started",
      item_id: "1",
      audio_start_ms: 1000,
    });
    tracker.receive({
      type: "input_audio_buffer.speech_stopped",
      item_id: "1",
      audio_end_ms: 3600,
    });
    const event = {
      type: "conversation.item.input_audio_transcription.completed",
      item_id: "1",
      transcript: "Ich möchte mein Paket abholen.",
    };
    expect(tracker.receive(event)).toEqual({
      transcript: event.transcript,
      speechMs: 2600,
    });
    expect(tracker.receive(event)).toBeUndefined();
  });
  it("does not fabricate duration or count a transcript before server classification", () => {
    const result = new RealtimeSpeechTracker().receive({
      type: "conversation.item.input_audio_transcription.completed",
      item_id: "2",
      transcript: "Hallo",
    });
    expect(result?.speechMs).toBe(0);
    const state = sessionReducer(initialSessionState, {
      type: "RECEIVE_SPEECH",
      transcript: "Hallo",
    });
    expect(state.spokenTurns).toBe(0);
    expect(state.canFinish).toBe(false);
    expect(
      sessionReducer(state, {
        type: "SERVER_TURN_COUNT",
        meaningfulSpokenTurns: 5,
      }).canFinish,
    ).toBe(true);
  });
});
