import { describe, expect, it } from "vitest";
import { realtimeResponseProblem } from "./realtime-response";
import { voiceErrorMessage } from "./voice-errors";

describe("realtime response completion", () => {
  it.each([
    ["incomplete", "max_output_tokens", "voice_response_limit"],
    ["incomplete", "content_filter", "voice_response_incomplete"],
    ["incomplete", undefined, "voice_response_incomplete"],
    ["failed", undefined, "voice_response_failed"],
  ])("reports %s / %s without hiding the cause", (status, reason, expected) => {
    expect(
      realtimeResponseProblem({
        type: "response.done",
        response: {
          status,
          status_details: { reason },
        },
      }),
    ).toBe(expected);
    expect(voiceErrorMessage(new Error(expected))).toContain("Bitte");
    expect(voiceErrorMessage(new Error(expected))).not.toContain("gestartet");
  });
  it.each([
    {},
    { type: "response.done" },
    { type: "response.done", response: null },
    { type: "response.done", response: "invalid" },
    { type: "response.done", response: { status: "completed" } },
    {
      type: "response.done",
      response: {
        status: "cancelled",
        status_details: { reason: "turn_detected" },
      },
    },
    { type: "response.output_audio_transcript.done" },
    { type: "output_audio_buffer.stopped" },
  ])(
    "does not report normal completion, interruption, or unrelated events",
    (event) => {
      expect(realtimeResponseProblem(event)).toBeUndefined();
    },
  );
});
