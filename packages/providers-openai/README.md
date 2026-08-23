# @ai-tutor/providers-openai

OpenAI adapters behind the ports in `@ai-tutor/application`. Vendor model,
transport, and event details stop at this package boundary.

## Package layout

| File | Purpose |
| --- | --- |
| `src/realtime.ts` | WebRTC call creation, trusted realtime session configuration, event normalization, and hangup. |
| `src/analysis.ts` | Structured post-session analysis and retry-assessment calls. |
| `src/index.ts` | Public adapter exports. |

The API supplies authenticated learner/session context and trusted prompts; this adapter translates them into OpenAI requests and maps responses back to application contracts. It does not decide mastery, objective completion, feedback priority, or persistence.

## Realtime voice

`OpenAiRealtimeVoiceProvider` implements the direct-WebRTC topology from ADR 006:
the authenticated mobile client sends its SDP offer to the API; the server combines
it with trusted configuration and calls `POST /v1/realtime/calls`; media then flows
directly between the mobile peer and OpenAI.

The adapter uses multipart `sdp` and `session` fields, server-only bearer
authentication, a privacy-preserving safety identifier, a German transcription
configuration, semantic VAD, a configured voice, and `max_output_tokens`. It returns
the SDP answer and preserves the provider call handle from the `Location` header so
the documented hangup operation remains available.

```text
mobile SDP offer -> API authorization -> this adapter -> OpenAI SDP answer
mobile media/data channel <---------------------------> OpenAI Realtime
client-relayed final events -> API -> server-side evidence classification
```

The default live configuration uses:

- regional origin: `https://eu.api.openai.com`;
- Realtime model: `gpt-realtime-2.1`;
- transcription: `whisper-1`;
- voice: `marin`;
- output cap: 300 tokens.

Production configuration rejects a floating `gpt-realtime` alias. Trusted rendered
roleplay instructions are required whenever `OPENAI_API_KEY` is present. No provider
key or reusable secret is returned to the mobile app.

## Deliberate limits

- There is no invented provider session-duration field or hostile-client minute
  enforcement.
- Direct WebRTC events are client-relayed and default to
  `sourceTrust=client_relayed`.
- Transcript events do not fabricate speech duration.
- `response.cancel` and `output_audio_buffer.clear` are sent by the mobile data
  channel for barge-in; the server does not pretend to observe that channel.

## Verification status

| Task | Status |
|---|---|
| Server adapter, trusted config, secret containment | done, unit-tested |
| Provider call handle and hangup | done, unit-tested |
| Event normalization and source trust | done, unit-tested |
| Shared provider contract suite | passing |
| Mobile WebRTC media/data channel | implemented; Android project generated |
| OpenAI key and `gpt-realtime-2.1` access | verified with HTTP 200 against the EU model endpoint |
| Live OpenAI WebRTC call | not run; requires a native peer/device |
| On-device German turns, barge-in, reconnect | not run; requires credentials and a device |

The Android Gradle build was started, but dependency download exceeded the bounded
build window; no APK is claimed. Live testing also remains gated by the documented
processor/DPA and regional-processing prerequisites.
