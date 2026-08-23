# Mobile application

`@ai-tutor/mobile` is the Expo/React Native client for the speaking-first German tutor. It presents onboarding, the Daily Mission, scenario roleplay, feedback and retry, review, and progress experiences. Android native files are generated for the development client; Expo Router owns navigation.

## Responsibilities

- Render the learner-facing workflow and accessible voice controls.
- Authenticate and call the server API with a Supabase access token.
- Establish WebRTC media and data channels for realtime voice.
- Maintain resilient UI state for listening, processing, AI speech, pause, reconnect, and retry.
- Distinguish typed activity from server-confirmed meaningful spoken turns.

The mobile app is not authoritative for mastery, objective completion, speaking-minute accounting, or persistent learner memory. Those decisions are made by the server and domain layer.

## Layout

| Path | Purpose |
| --- | --- |
| `app/` | Expo Router screens and root layout. |
| `src/learning-client.ts` | API abstraction with HTTP and deterministic fake implementations. |
| `src/realtime-transport.ts` | Native WebRTC media/data-channel transport and interruption handling. |
| `src/session-machine.ts` | Pure reducer for voice-session UI state. |
| `src/types.ts` | Client presentation types. |
| `.maestro/` | Device-level learning-loop and interruption/retry flows. |
| `android/` | Generated/customized Android native project for the Expo development client. |

## Learning-session workflow

```text
sign in -> onboarding -> baseline speech -> Daily Mission
  -> create Scenario session -> briefing -> realtime roleplay
  -> server confirms meaningful turns -> finish roleplay
  -> focused feedback -> spoken retry -> review/progress
```

`FakeLearningClient` supports deterministic UI development without a server. Set `EXPO_PUBLIC_USE_HTTP_API=true` to use `HttpLearningClient`, together with `EXPO_PUBLIC_API_URL` and a development `EXPO_PUBLIC_API_TOKEN`. The token mechanism is currently development-oriented; production sign-in should provide the Supabase session token directly and must not bake a reusable token into an app bundle.

## Development

From the repository root:

```powershell
npm run dev:mobile
npm run android --workspace=@ai-tutor/mobile
npm run test --workspace=@ai-tutor/mobile
npm run typecheck --workspace=@ai-tutor/mobile
```

The native realtime transport requires a development build/device; it is not available in Expo Go. Maestro flows can be run with `npm run e2e:maestro --workspace=@ai-tutor/mobile` after a compatible app build is installed.
