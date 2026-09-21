/**
 * OpenAI Realtime adapter (docs/07 §6, ADR 006, docs/15 §4).
 *
 * Topology: the mobile client produces an SDP offer and sends it to our API. This
 * adapter combines that offer with trusted server-side configuration, calls the
 * provider's unified calls endpoint, and returns the SDP answer. Media then flows
 * directly between the client and the provider — Cloud Run stays in the
 * initialization path but never in the media path.
 *
 * Everything vendor-specific stops here: the port speaks `RealtimeCallInput` and
 * `NormalizedUtteranceContract`, so an ElevenLabs adapter can satisfy the same
 * contract without the domain noticing.
 *
 * API surface confirmed against the current provider documentation
 * (developers.openai.com, fetched 2026-08-14): `POST /v1/realtime/calls`,
 * `multipart/form-data` with `sdp` and `session` fields, SDP answer returned as
 * plain text.
 */

import { createHash } from "node:crypto";
import { ProviderError } from "@ai-tutor/application";
import type {
  RealtimeCall,
  RealtimeCallInput,
  RealtimeVoiceProvider,
} from "@ai-tutor/application";
import type { NormalizedUtteranceContract } from "@ai-tutor/contracts";

export const OPENAI_REALTIME_CALLS_URL =
  "https://api.openai.com/v1/realtime/calls";

/**
 * A pinned snapshot is mandatory (docs/14 §1, docs/19 §7 item 7): a floating alias
 * is a benchmark input, never a silent production upgrade, and every stored
 * analysis references the exact model that produced it.
 */
const PINNED_MODEL_PATTERN = /^gpt-realtime-\d+(?:\.\d+)?$/u;

export interface OpenAiRealtimeConfig {
  apiKey: string;
  model: string;
  voice: string;
  maxOutputTokens: number;
  /** Regional API origin. Production defaults should use the EU data-residency domain. */
  baseUrl?: string;
  /** Injectable for tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
}

export interface RealtimeSessionConfigInput {
  instructions: string;
  model: string;
  voice: string;
  maxOutputTokens: number;
}

export interface RealtimeSessionConfig {
  type: "realtime";
  model: string;
  instructions: string;
  max_output_tokens: number;
  audio: {
    input: {
      transcription: { model: string; language: string };
      turn_detection: { type: string };
      noise_reduction: { type: string };
    };
    output: { voice: string };
  };
}

export function buildRealtimeSessionConfig(
  input: RealtimeSessionConfigInput,
): RealtimeSessionConfig {
  if (!PINNED_MODEL_PATTERN.test(input.model)) {
    throw new ProviderError(
      "invalid_request",
      `Realtime model "${input.model}" is not a pinned snapshot. Use an explicit version such as gpt-realtime-2.1.`,
      false,
    );
  }

  return {
    type: "realtime",
    model: input.model,
    instructions: input.instructions,
    // A hard generation ceiling, not a sentence boundary. Leave audio token
    // headroom; the versioned prompt controls conversational brevity.
    max_output_tokens: input.maxOutputTokens,
    audio: {
      input: {
        transcription: { model: "whisper-1", language: "de" },
        turn_detection: { type: "semantic_vad" },
        noise_reduction: { type: "near_field" },
      },
      output: { voice: input.voice },
    },
  };
}

export class OpenAiRealtimeVoiceProvider implements RealtimeVoiceProvider {
  private readonly fetchImpl: typeof fetch;
  private readonly callsUrl: string;

  constructor(private readonly config: OpenAiRealtimeConfig) {
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch;
    this.callsUrl = `${(config.baseUrl ?? "https://api.openai.com").replace(/\/$/u, "")}/v1/realtime/calls`;
  }

  async initializeCall(input: RealtimeCallInput): Promise<RealtimeCall> {
    const instructions =
      typeof input.safeConfiguration.instructions === "string"
        ? input.safeConfiguration.instructions
        : "";

    const session = buildRealtimeSessionConfig({
      instructions,
      model: this.config.model,
      voice: this.config.voice,
      maxOutputTokens: this.config.maxOutputTokens,
    });

    const body = new FormData();
    // These must be regular form fields. Supplying a Blob/file name makes the
    // unified calls endpoint treat the part as a file and report that the `sdp`
    // field is missing.
    body.set("sdp", input.sdpOffer);
    body.set("session", JSON.stringify(session));

    let response: Response;
    try {
      response = await this.fetchImpl(this.callsUrl, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.config.apiKey}`,
          // Hashed, never the raw session id: a provider-side breach must not be
          // linkable back to a learner or a session (docs/16 §5).
          "openai-safety-identifier": hashIdentifier(input.sessionId),
        },
        body,
      });
    } catch {
      // Never surface the original message: it can echo request headers.
      throw new ProviderError(
        "unavailable",
        "Realtime call initialization failed at the transport layer.",
        true,
      );
    }

    if (!response.ok) {
      throw toProviderError(response.status);
    }

    const sdpAnswer = await response.text();
    const callId = parseCallId(response.headers.get("location"));
    return {
      // OpenAI documents this handle in the Location header. Keeping the actual
      // value is required for the supported hangup endpoint.
      callId,
      sdpAnswer,
    };
  }

  /**
   * Under the direct-WebRTC topology the provider's data-channel events reach the
   * client, not this process. Normalization of relayed events is
   * `normalizeRealtimeEvent`; this method exists for a future trusted sideband and
   * yields nothing today rather than pretending to observe the stream.
   */
  normalizedEvents(
    _callId: string,
  ): AsyncIterable<NormalizedUtteranceContract> {
    void _callId;
    // Not a generator: there is genuinely nothing to yield from this process
    // today, and an empty `async *` only invites a future reader to assume the
    // stream is being consumed here.
    return {
      [Symbol.asyncIterator]: () => ({
        next: () =>
          Promise.resolve({
            done: true as const,
            value: undefined as never,
          }),
      }),
    };
  }

  /** Barge-in: `response.cancel` is a data-channel client event sent by the app. */
  async cancelResponse(_callId: string): Promise<void> {
    void _callId;
  }

  async closeCall(callId: string): Promise<void> {
    if (!/^[A-Za-z0-9_-]{1,200}$/u.test(callId))
      throw new ProviderError(
        "invalid_request",
        "Invalid Realtime call id.",
        false,
      );
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.callsUrl}/${callId}/hangup`, {
        method: "POST",
        headers: { authorization: `Bearer ${this.config.apiKey}` },
      });
    } catch {
      throw new ProviderError(
        "unavailable",
        "Realtime hangup failed at the transport layer.",
        true,
      );
    }
    if (!response.ok) throw toProviderError(response.status);
  }
}

function parseCallId(location: string | null): string {
  const callId = location?.split("/").filter(Boolean).at(-1);
  if (!callId || !/^[A-Za-z0-9_-]{1,200}$/u.test(callId))
    throw new ProviderError(
      "unavailable",
      "Realtime response did not include a valid call handle.",
      true,
    );
  return callId;
}

function toProviderError(status: number): ProviderError {
  if (status === 429) {
    return new ProviderError(
      "rate_limited",
      "Realtime rate limit reached.",
      true,
    );
  }
  if (status >= 500) {
    return new ProviderError(
      "unavailable",
      "Realtime provider unavailable.",
      true,
    );
  }
  return new ProviderError(
    "invalid_request",
    `Realtime call rejected with status ${status}.`,
    false,
  );
}

function hashIdentifier(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

// ---------------------------------------------------------------------------
// Event normalization
// ---------------------------------------------------------------------------

export interface NormalizationOptions {
  /**
   * Defaults to `client_relayed`: under D1 these events are relayed by the app, so
   * they are adequate for learning UX and analytics but are not a billing
   * authority (docs/13 §2, docs/15 §4.4).
   */
  sourceTrust?: NormalizedUtteranceContract["sourceTrust"];
  occurredAt?: string;
}

interface RealtimeEventShape {
  type?: string;
  transcript?: string;
  item?: {
    role?: string;
    content?: { type?: string; transcript?: string }[];
  };
}

export function normalizeRealtimeEvent(
  event: RealtimeEventShape,
  options: NormalizationOptions = {},
): NormalizedUtteranceContract | undefined {
  const sourceTrust = options.sourceTrust ?? "client_relayed";
  const occurredAt = options.occurredAt ?? new Date(0).toISOString();

  if (event.type === "conversation.item.input_audio_transcription.completed") {
    return build("learner", event.transcript, sourceTrust, occurredAt);
  }

  if (
    event.type === "conversation.item.done" &&
    event.item?.role === "assistant"
  ) {
    const transcript = event.item.content?.find(
      (part) => typeof part.transcript === "string",
    )?.transcript;
    return build("tutor", transcript, sourceTrust, occurredAt);
  }

  // Deltas and lifecycle events carry no finalized turn. Emitting on them would
  // let a partial transcript be counted as a spoken turn.
  return undefined;
}

function build(
  role: "learner" | "tutor",
  transcript: string | undefined,
  sourceTrust: NormalizedUtteranceContract["sourceTrust"],
  occurredAt: string,
): NormalizedUtteranceContract | undefined {
  if (transcript === undefined || transcript.trim().length === 0)
    return undefined;
  return {
    role,
    modality: "speech",
    transcript,
    // The provider event carries no voice-activity duration. Fabricating one would
    // let a noise utterance pass the classifier's duration gate, so the caller
    // must supply a measured value before classification.
    speechMs: 0,
    isFinal: true,
    occurredAt,
    sourceTrust,
  };
}
