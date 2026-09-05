import { describe, expect, it, vi } from "vitest";
import { ProviderError } from "@ai-tutor/application";
import {
  OPENAI_REALTIME_CALLS_URL,
  OpenAiRealtimeVoiceProvider,
  buildRealtimeSessionConfig,
  normalizeRealtimeEvent,
  type OpenAiRealtimeConfig,
} from "../src/index.js";

const API_KEY = "sk-test-000000000000000000000000";

function provider(
  overrides: Partial<OpenAiRealtimeConfig> = {},
  response: () => Promise<Response> = async () =>
    new Response("v=0\r\no=- answer", {
      status: 201,
      headers: { location: "/v1/realtime/calls/rtc_test_123" },
    }),
) {
  // Record requests explicitly rather than indexing vi's mock tuples, which
  // `noUncheckedIndexedAccess` rejects.
  const requests: { url: string; init: RequestInit }[] = [];
  const fetchImpl = vi.fn(async (url: unknown, init: unknown) => {
    requests.push({ url: String(url), init: init as RequestInit });
    return response();
  });
  const instance = new OpenAiRealtimeVoiceProvider({
    apiKey: API_KEY,
    model: "gpt-realtime-2.1",
    voice: "marin",
    maxOutputTokens: 300,
    fetchImpl: fetchImpl as unknown as typeof fetch,
    ...overrides,
  });
  const lastRequest = (): { url: string; init: RequestInit } => {
    const request = requests.at(-1);
    if (request === undefined) throw new Error("no request was made");
    return request;
  };
  return { instance, lastRequest };
}

const callInput = {
  sessionId: "9f1d0a5e-0000-4000-8000-000000000001",
  sdpOffer: "v=0\r\no=- offer",
  safeConfiguration: { instructions: "Bleib in der Rolle.", language: "de" },
};

describe("initializeCall request shape", () => {
  it("posts the SDP offer to the documented unified calls endpoint", async () => {
    const { instance, lastRequest } = provider();
    await instance.initializeCall(callInput);

    const { url, init } = lastRequest();
    expect(url).toBe(OPENAI_REALTIME_CALLS_URL);
    expect(init.method).toBe("POST");
  });

  it("sends multipart form data carrying sdp and session fields", async () => {
    const { instance, lastRequest } = provider();
    await instance.initializeCall(callInput);

    const body = lastRequest().init.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    expect(body.get("sdp")).toBe(callInput.sdpOffer);
    const session = JSON.parse(String(body.get("session")));
    expect(session.type).toBe("realtime");
    expect(session.model).toBe("gpt-realtime-2.1");
  });

  it("uses an explicitly configured regional endpoint", async () => {
    const { instance, lastRequest } = provider({
      baseUrl: "https://eu.api.openai.com/",
    });
    await instance.initializeCall(callInput);

    expect(lastRequest().url).toBe(
      "https://eu.api.openai.com/v1/realtime/calls",
    );
  });

  it("authorizes with the standard provider key server-side", async () => {
    const { instance, lastRequest } = provider();
    await instance.initializeCall(callInput);

    const headers = new Headers(lastRequest().init.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${API_KEY}`);
  });

  it("returns the provider SDP answer and an opaque call id", async () => {
    const { instance } = provider();
    const call = await instance.initializeCall(callInput);

    expect(call.sdpAnswer).toContain("answer");
    // docs/15 §4.2 — no internal identifier may travel with the call handle.
    expect(call.callId).toBe("rtc_test_123");
  });
});

describe("no identifier or secret leaves the trust boundary", () => {
  it("sends a hashed safety identifier, never the raw session id", async () => {
    const { instance, lastRequest } = provider();
    await instance.initializeCall(callInput);

    const request = JSON.stringify([
      Object.fromEntries(new Headers(lastRequest().init.headers).entries()),
      String((lastRequest().init.body as FormData).get("session")),
    ]);
    expect(request).not.toContain(callInput.sessionId);

    const safetyId = new Headers(lastRequest().init.headers).get(
      "openai-safety-identifier",
    );
    expect(safetyId).toMatch(/^[a-f0-9]{64}$/u);
  });

  it("keeps the api key out of the returned call handle", async () => {
    const { instance } = provider();
    const call = await instance.initializeCall(callInput);
    expect(JSON.stringify(call)).not.toContain(API_KEY);
  });

  it("keeps the api key out of error messages", async () => {
    const { instance } = provider(
      {},
      async () =>
        new Response(`upstream rejected key ${API_KEY}`, { status: 401 }),
    );
    await expect(instance.initializeCall(callInput)).rejects.toSatisfy(
      (error: unknown) => !JSON.stringify(String(error)).includes(API_KEY),
    );
  });
});

describe("provider errors are normalized", () => {
  it.each([
    [429, "rate_limited", true],
    [500, "unavailable", true],
    [503, "unavailable", true],
    [400, "invalid_request", false],
    [401, "invalid_request", false],
  ])("maps HTTP %i to %s", async (status, code, retryable) => {
    const { instance } = provider(
      {},
      async () => new Response("no", { status }),
    );
    await expect(instance.initializeCall(callInput)).rejects.toMatchObject({
      code,
      retryable,
    });
  });

  it("wraps a transport failure rather than leaking it", async () => {
    const { instance } = provider({}, async () => {
      throw new Error("socket hang up");
    });
    const error = await instance.initializeCall(callInput).catch((e) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect(error.retryable).toBe(true);
  });
});

describe("call lifecycle", () => {
  it("rejects a successful response without the documented call handle", async () => {
    const { instance } = provider(
      {},
      async () => new Response("answer", { status: 201 }),
    );
    await expect(instance.initializeCall(callInput)).rejects.toMatchObject({
      code: "unavailable",
      retryable: true,
    });
  });

  it("uses the provider call id to hang up", async () => {
    const { instance, lastRequest } = provider();
    await instance.closeCall("rtc_test_123");
    expect(lastRequest().url).toBe(
      `${OPENAI_REALTIME_CALLS_URL}/rtc_test_123/hangup`,
    );
    expect(lastRequest().init.method).toBe("POST");
  });
});

describe("buildRealtimeSessionConfig", () => {
  it("caps tutor output tokens using the supported field", () => {
    const session = buildRealtimeSessionConfig({
      instructions: "x",
      model: "gpt-realtime-2.1",
      voice: "marin",
      maxOutputTokens: 300,
    });
    // docs/15 §2.3 — tutor audio is cost without learning value, so the cap is an
    // economics control as much as a pedagogy one.
    expect(session.max_output_tokens).toBe(300);
  });

  it("requests German transcription for the learner channel", () => {
    const session = buildRealtimeSessionConfig({
      instructions: "x",
      model: "gpt-realtime-2.1",
      voice: "marin",
      maxOutputTokens: 300,
    });
    expect(session.audio.input.transcription.language).toBe("de");
  });

  it("pins an explicit model snapshot rather than a floating alias", () => {
    expect(() =>
      buildRealtimeSessionConfig({
        instructions: "x",
        model: "gpt-realtime",
        voice: "marin",
        maxOutputTokens: 300,
      }),
    ).toThrow(/pinned/iu);
  });

  it("carries the trusted instructions the server supplied", () => {
    const session = buildRealtimeSessionConfig({
      instructions: "Bleib in der Rolle.",
      model: "gpt-realtime-2.1",
      voice: "marin",
      maxOutputTokens: 300,
    });
    expect(session.instructions).toBe("Bleib in der Rolle.");
  });
});

describe("normalizeRealtimeEvent", () => {
  it("normalizes a finalized learner transcript", () => {
    const utterance = normalizeRealtimeEvent({
      type: "conversation.item.input_audio_transcription.completed",
      transcript: "Ich interessiere mich für die Wohnung.",
    });
    expect(utterance).toMatchObject({
      role: "learner",
      modality: "speech",
      isFinal: true,
      transcript: "Ich interessiere mich für die Wohnung.",
    });
  });

  it("marks client-relayed events as untrusted by default", () => {
    // docs/13 §2 — under the direct-WebRTC topology these arrive via the client,
    // so they are adequate for learning UX but never a billing authority.
    const utterance = normalizeRealtimeEvent({
      type: "conversation.item.input_audio_transcription.completed",
      transcript: "Hallo",
    });
    expect(utterance?.sourceTrust).toBe("client_relayed");
  });

  it("honours a trusted sideband channel when one is proven", () => {
    const utterance = normalizeRealtimeEvent(
      {
        type: "conversation.item.input_audio_transcription.completed",
        transcript: "Hallo",
      },
      { sourceTrust: "provider_attested" },
    );
    expect(utterance?.sourceTrust).toBe("provider_attested");
  });

  it("normalizes a finished tutor item", () => {
    const utterance = normalizeRealtimeEvent({
      type: "conversation.item.done",
      item: {
        role: "assistant",
        content: [{ type: "output_audio", transcript: "Guten Tag." }],
      },
    });
    expect(utterance).toMatchObject({
      role: "tutor",
      transcript: "Guten Tag.",
    });
  });

  it("ignores non-final and unrelated provider events", () => {
    expect(
      normalizeRealtimeEvent({ type: "response.output_audio.delta" }),
    ).toBeUndefined();
    expect(
      normalizeRealtimeEvent({ type: "conversation.item.created" }),
    ).toBeUndefined();
  });

  it("ignores an empty transcript rather than emitting a blank turn", () => {
    expect(
      normalizeRealtimeEvent({
        type: "conversation.item.input_audio_transcription.completed",
        transcript: "   ",
      }),
    ).toBeUndefined();
  });

  it("never invents a speech duration it cannot observe", () => {
    const utterance = normalizeRealtimeEvent({
      type: "conversation.item.input_audio_transcription.completed",
      transcript: "Hallo",
    });
    // The classifier needs a real measurement; a fabricated speechMs would let a
    // noise turn pass as meaningful (docs/13 §2).
    expect(utterance?.speechMs).toBe(0);
  });
});
