/**
 * Provider contract suite (docs/19 Phase E step 8).
 *
 * Every `RealtimeVoiceProvider` and `PedagogyAnalysisProvider` implementation must
 * pass these, so a future ElevenLabs adapter is held to the same behaviour as the
 * OpenAI one and as the fakes. It lives in `src` behind the `./testing` export
 * rather than in a test file, because a suite only reachable from inside one
 * package cannot hold a second adapter to anything.
 */

import { describe, expect, it } from "vitest";
import type {
  PedagogyAnalysisProvider,
  RealtimeVoiceProvider,
} from "../ports.js";

export function realtimeProviderContract(
  name: string,
  create: () => RealtimeVoiceProvider,
): void {
  describe(`${name} realtime provider contract`, () => {
    it("returns an opaque call id and an SDP answer", async () => {
      const call = await create().initializeCall({
        sessionId: "9f1d0a5e-0000-4000-8000-000000000001",
        sdpOffer: "v=0\r\no=- offer",
        safeConfiguration: {
          instructions: "Bleib in der Rolle.",
          language: "de",
        },
      });
      expect(call.sdpAnswer.length).toBeGreaterThan(0);
      // docs/15 §4.2 — no internal identifier may travel with the handle.
      expect(call.callId).not.toContain("9f1d0a5e-0000-4000-8000-000000000001");
    });

    it("emits only finalized, provider-neutral events", async () => {
      const events = [];
      for await (const event of create().normalizedEvents("call-1")) {
        events.push(event);
      }
      // A provider that relays events through the client legitimately yields
      // none here; what it must never do is emit a non-final turn.
      expect(events.every((event) => event.isFinal)).toBe(true);
      expect(
        events.every(
          (event) => event.role === "learner" || event.role === "tutor",
        ),
      ).toBe(true);
    });

    it("accepts cancellation and close without throwing", async () => {
      const provider = create();
      await expect(provider.cancelResponse("call-1")).resolves.toBeUndefined();
      await expect(provider.closeCall("call-1")).resolves.toBeUndefined();
    });
  });
}

export function analysisProviderContract(
  name: string,
  create: () => PedagogyAnalysisProvider,
): void {
  describe(`${name} analysis provider contract`, () => {
    const input = {
      scenarioSessionId: "s1",
      analysisVersion: "p1.0:1:1",
      transcript: [],
    };

    it("returns schema-versioned structured analysis", async () => {
      const result = await create().analyzeSession(input);
      expect(result.schemaVersion).toBe(1);
      expect(result.retryTask.promptZh.length).toBeGreaterThan(0);
    });

    it("exposes raw output so the validation pipeline can quarantine it", async () => {
      // docs/14 §6 — the adapter must not swallow a schema violation by throwing.
      await expect(create().analyzeSessionRaw(input)).resolves.toBeTypeOf(
        "object",
      );
    });
  });
}
