import { describe, expect, it } from "vitest";
import { safeTelemetry, tutorLearnerRatio } from "../src/index.js";

describe("privacy-safe observability", () => {
  it("drops content, credentials, identifiers and nested payloads", () => {
    expect(
      safeTelemetry({
        eventName: "analysis_failed",
        errorCode: "timeout",
        email: "x@y.test",
        transcript: "secret",
        token: "secret",
        payload: { audio: "bytes" },
      }),
    ).toEqual({ eventName: "analysis_failed", errorCode: "timeout" });
  });
  it("computes cost attribution ratio without pretending zero learner audio is valid", () => {
    expect(tutorLearnerRatio(100, 70)).toBeCloseTo(0.7);
    expect(tutorLearnerRatio(0, 20)).toBeNull();
  });
});
