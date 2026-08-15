import { describe, expect, it } from "vitest";
import {
  analysisProviderContract,
  realtimeProviderContract,
} from "../src/testing/provider-contract.js";
import {
  FakePedagogyAnalysisProvider,
  FakeRealtimeVoiceProvider,
  ProviderError,
} from "../src/index.js";

realtimeProviderContract("fake", () => new FakeRealtimeVoiceProvider());
analysisProviderContract("fake", () => new FakePedagogyAnalysisProvider());

describe("failure fixtures", () => {
  it("records fake call lifecycle operations", async () => {
    const provider = new FakeRealtimeVoiceProvider();
    await provider.cancelResponse("c1");
    await provider.closeCall("c1");
    await provider.closeCall("c1");
    expect(provider.cancelledCallIds).toEqual(["c1"]);
    expect(provider.closedCallIds).toEqual(["c1", "c1"]);
  });

  it("returns a deterministic partial-objective analysis fixture", async () => {
    const result = await new FakePedagogyAnalysisProvider(
      "partial",
    ).analyzeSession({
      scenarioSessionId: "s",
      analysisVersion: "p1.0:1:1",
      transcript: [],
    });
    expect(result.taskSuccess).toBe("partial");
  });

  it("normalizes a transport-level provider failure", async () => {
    // Distinct from a schema-violating body, which resolves and is handled by
    // the validation pipeline — see fixtures.test.ts.
    await expect(
      new FakePedagogyAnalysisProvider("provider_failure").analyzeSession({
        scenarioSessionId: "s",
        analysisVersion: "p1.0:1:1",
        transcript: [],
      }),
    ).rejects.toMatchObject({ code: "unavailable", retryable: true });
  });

  it("normalizes realtime provider failure", async () => {
    await expect(
      new FakeRealtimeVoiceProvider("provider_failure").initializeCall({
        sessionId: "s",
        sdpOffer: "x",
        safeConfiguration: {},
      }),
    ).rejects.toMatchObject({ code: "unavailable", retryable: true });
  });
  it("models interruption and reconnect deterministically", async () => {
    const interrupted = new FakeRealtimeVoiceProvider("interruption");
    const consume = async () => {
      for await (const _event of interrupted.normalizedEvents("c")) {
        void _event;
      }
    };
    await expect(consume()).rejects.toBeInstanceOf(ProviderError);
    const provider = new FakeRealtimeVoiceProvider("reconnect");
    const reconnect = await provider.initializeCall({
      sessionId: "s",
      sdpOffer: "again",
      safeConfiguration: {},
    });
    expect(reconnect.sdpAnswer).toContain("again");
    const firstStream = async () => {
      for await (const _event of provider.normalizedEvents(reconnect.callId)) {
        void _event;
      }
    };
    await expect(firstStream()).rejects.toMatchObject({
      code: "interrupted",
      retryable: true,
    });
    const resumedEvents = [];
    for await (const event of provider.normalizedEvents(reconnect.callId)) {
      resumedEvents.push(event);
    }
    expect(resumedEvents.some((event) => event.role === "learner")).toBe(true);
  });
});
