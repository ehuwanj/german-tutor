/**
 * The OpenAI adapter must satisfy the same provider contract as the fakes and as a
 * future ElevenLabs adapter (docs/19 Phase E step 8).
 *
 * Run against a stubbed transport rather than the live API: the contract is about
 * adapter behaviour, and gating it on a network call would make it unrunnable in
 * CI. The live-provider run is a separate, credential-gated step.
 */
import { realtimeProviderContract } from "@ai-tutor/application/testing";
import { OpenAiRealtimeVoiceProvider } from "../src/index.js";

realtimeProviderContract(
  "openai",
  () =>
    new OpenAiRealtimeVoiceProvider({
      apiKey: "sk-test-000000000000000000000000",
      model: "gpt-realtime-2.1",
      voice: "marin",
      maxOutputTokens: 300,
      fetchImpl: (async () =>
        new Response("v=0\r\no=- answer", {
          status: 201,
          headers: { location: "/v1/realtime/calls/rtc_contract" },
        })) as unknown as typeof fetch,
    }),
);
