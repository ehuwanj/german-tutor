# Mobile application

`@ai-tutor/mobile` is the Expo/React Native client for the speaking-first German tutor on Android and iOS. It presents onboarding, the Daily Mission, scenario roleplay, feedback and retry, review, and progress experiences. Android native files are checked in for local development; iOS uses Expo continuous native generation and EAS Build. Expo Router owns navigation.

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
| `eas.json` | iPhone device, simulator, preview, and production cloud-build profiles. |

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
npm run ios --workspace=@ai-tutor/mobile # requires macOS and Xcode
npm run test --workspace=@ai-tutor/mobile
npm run typecheck --workspace=@ai-tutor/mobile
```

The native realtime transport requires a development build/device; it is not available in Expo Go. Maestro flows can be run with `npm run e2e:maestro --workspace=@ai-tutor/mobile` after a compatible app build is installed. The device suite covers the complete fake-provider learning loop, interruption recovery, and the speaking gate/session controls.

## iPhone development

On macOS with Xcode, run `npm run ios --workspace=@ai-tutor/mobile` for a local iOS Simulator build. From Windows, Linux, or macOS, install and authenticate the EAS CLI and create a signed development build in the cloud:

```powershell
npm install --global eas-cli
eas login
npm run ios:build:development --workspace=@ai-tutor/mobile
```

An Apple Developer account is required for a signed physical-device build. On iOS 16 or newer, enable Developer Mode before installing the development `.ipa`. Use `ios:build:simulator` for an unsigned simulator artifact and `ios:build:production` for an App Store/TestFlight build. The first EAS build links this app directory to an Expo project and configures signing credentials interactively.

## Install on a phone

The installation commands build, install, and launch the native development client. Keep the phone unlocked and accept its USB debugging/developer trust prompt.

### Android phone

Connect an Android phone by USB, enable Developer options and USB debugging, then run:

```powershell
npm run install:android --workspace=@ai-tutor/mobile
```

This uses the checked-in Android project and installs the app through ADB. To select and install an existing EAS Android build on an emulator instead, run `npm run install:android:cloud --workspace=@ai-tutor/mobile`.

### iPhone

Local installation requires macOS, Xcode, an Apple signing team, and a trusted USB-connected iPhone:

```powershell
npm run install:iphone --workspace=@ai-tutor/mobile
```

From Windows or Linux, register the physical iPhone and create a new signed cloud build:

```powershell
npm run register:iphone --workspace=@ai-tutor/mobile
npm run ios:build:development --workspace=@ai-tutor/mobile
```

Open the resulting EAS build page on the registered iPhone and tap **Install**, or scan its installation QR code. Apple ad hoc signing only permits devices registered before that build was created. For an iOS Simulator on macOS, first create a simulator build with `ios:build:simulator`, then install one with `install:iphone:simulator`.

To create installable development builds for Android and registered iPhones together, run:

```powershell
npm run install:devices:build --workspace=@ai-tutor/mobile
```
