# Mobile application

`@ai-tutor/mobile` is the Expo/React Native client for the speaking-first German tutor on Android and iOS. It presents onboarding, the Daily Mission, scenario roleplay, feedback and retry, review, and progress experiences. Android native files are checked in for local development; iOS uses Expo continuous native generation and EAS Build. Expo Router owns navigation.

## Responsibilities

The visible brand is **VMate**, with **dein Deutschcoach** as its tagline. The
Android/iOS display name is **VMate – dein Deutschcoach**; package identifiers,
deep-link schemes, and saved login keys remain stable.

The header brand and the **Start** control return to the start page. Android Back
also returns from secondary screens. Leaving a voice screen closes its microphone;
Today offers to resume an unfinished roleplay or retry. Settings reads the signed-in
email from Supabase Auth, including after session restoration.

In HTTP mode, **Antwort sprechen** opens the microphone for the retry. The learner
stops recording, sees the finalized transcript, and taps **Antwort prüfen**. Provider
speech timing is relayed as `client_relayed`; retry assessment and evidence stay on
the server. Silence, interrupted capture, failed assessment, and request errors have
visible recovery states. The deterministic fake mode labels its simulated retry
explicitly and never opens a real microphone.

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

Use the installed app with an internet connection and allow microphone access
when prompted. The diagram follows the learner journey; German labels match the
screens and controls in the app.

```mermaid
flowchart TD
    Open["Open VMate"] --> Login{"Saved login available?"}
    Login -->|No| Auth["Anmelden: sign in or create an account"]
    Login -->|Yes| Restore["Restore login and saved step"]
    Auth --> Profile{"Learning profile ready?"}
    Restore --> Profile
    Profile -->|No| Onboarding["Dein Lernziel: choose goal, level and language"]
    Onboarding --> Baseline["Sprechprobe: check microphone and listen to your recording"]
    Profile -->|Setup unfinished| Baseline
    Profile -->|Yes| Today["Heute: see your Daily Mission"]
    Baseline --> Today

    Today -->|Sprechen starten| Briefing["Vorbereitung: read your role and the task"]
    Today -->|Choose another scenario| Practice["Üben: browse scenarios"]
    Practice --> Briefing
    Briefing --> Vocabulary["Wörter & Sätze: self-check key words, then sentence patterns"]
    Vocabulary --> Start["Start the roleplay"]
    Start --> Talk["Speak German with your AI conversation partner"]
    Talk --> Turns{"Enough server-confirmed spoken turns?"}
    Turns -->|No: keep speaking| Talk
    Turns -->|Yes: Szene beenden| Feedback["Dein Feedback: read strengths and focused corrections"]
    Feedback -->|Jetzt im Kontext anwenden| Retry["Noch einmal anwenden: speak a revised answer"]
    Retry --> Check["Stop recording, check transcript, tap Antwort prüfen"]
    Check --> Result{"Retry accepted?"}
    Result -->|No: try again| Retry
    Result -->|Yes| Review["Review: practise items that are due"]
    Review -->|Navigation| Progress["Fortschritt: view your learning progress"]
    Progress -->|Start| Today

    Today -->|Gespräch fortsetzen| Talk
    Today -->|Wiederholung fortsetzen| Retry
    Today -->|Navigation| Review
    Today -->|Navigation| Progress
    Today -->|Settings control| Settings["Einstellungen: edit profile and preferences"]
    Settings -->|Repeat microphone check| Baseline
    Settings -->|Abmelden| Auth
```

For a first session, sign in, complete your learning profile, and try the
**Sprechprobe**. This currently records and plays back a local microphone sample;
it is not a graded speaking assessment. Repeating it from **Einstellungen**
returns to Settings. Returning learners can continue their saved setup or open
**Heute** after login restoration.

From **Heute**, choose **Sprechen starten** for the recommended task, or use
**Üben** to select another scenario. Read **Vorbereitung**, then start the
vocabulary preparation: first speak and reveal the topic words, then formulate
and compare the sentence patterns. This is an ungraded self-check and does not
count as Scenario speech. Return to **Vorbereitung**, start the conversation,
speak aloud, and listen to the AI's replies. **Szene beenden** becomes
available once the server has confirmed the scenario's required spoken turns;
typing does not replace those turns, and the turn minimum alone does not prove
that every task objective was achieved.

After the conversation, read **Dein Feedback** and select **Jetzt im Kontext
anwenden**. In the retry, use **Antwort sprechen**, stop the recording, review the
transcript, and select **Antwort prüfen**. An unsuccessful retry stays open for
another attempt; an accepted retry leads to **Review**. **Review** and
**Fortschritt** are also available from navigation, so you can revisit practice
items and progress without starting a new roleplay.

| During a conversation | How to use it |
| --- | --- |
| Microphone controls | Connect the microphone if needed; use **Sprechen** to enable it and **Mikrofon pausieren** to mute it. |
| **Hinweis** | Request progressively more help with what to say. |
| **Untertitel an/aus** | Show or hide conversation transcripts. |
| **Pause / Fortsetzen** | Pause or resume microphone input. |
| **Start** or the header brand | Return home; leaving the voice screen closes the microphone. Resume an unfinished conversation or retry from **Heute**. |
| **Erneut versuchen** | Reconnect after a voice connection error. |

If another exercise is still open when starting a different scenario, the app
offers to resume it or explicitly abandon it before starting the new one. An
abandoned exercise is not counted as completed.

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

## Unit screen tests and live integration tests

Run `npm test --workspace=@ai-tutor/mobile` from the repository
root. The mocked screen tests live in `test/screens/` and require no
credentials, staging writes, emulator, or microphone.

The suite renders the actual `HomeScreen` with React Query and the session reducer.
Native host components and client boundaries are replaced for deterministic tests;
the learning loop uses a fresh `FakeLearningClient` for each test. Assertions check
visible outcomes, enabled controls, navigation, and client arguments.

| Screen | Verified workflow |
| --- | --- |
| Welcome | Start onboarding or open authentication. |
| Auth | Validate credentials, sign in/sign up, recover errors, route returning users by baseline state, restore login. |
| Onboarding | Select goal, level, language, persist profile and baseline checkpoint. |
| Baseline | Continue to Today; HTTP continuation sends zero unverified speech seconds; repeat from settings. |
| Today | Show mission and reason, open briefing, resume saved retry. |
| Practice | Select another scenario; handle empty results and retry loading errors. |
| Briefing | Display roles and launch the selected scenario. |
| Session | Enforce authored speech-turn gate, hints, captions, pause/resume, interruption recovery, completion. |
| Feedback | Display correction and strength; submit each rating; open targeted retry. |
| Retry | Keep unsuccessful retry open, advance successful retry to review, restore pending retry. |
| Review | Empty state, speech/text modality arguments, refresh queue after submission. |
| Progress | Evidence-backed improvement/focus output and cautious empty-state copy. |
| Settings | Load account/profile, recover account lookup, save edits, repeat baseline, sign out and clear cached account. |

`VoiceSample` and `SpokenRetryView` are boundary stubs in this suite: it verifies
their parent callbacks and session props, not microphone capture. Simulated speech
does not verify server metering, learning evidence, or physical audio. Keep running
the existing voice-controller unit tests, Maestro device flows, and separately
live integration suite for those layers.

Run `npm run test:integration --workspace=@ai-tutor/mobile` to connect the actual
`HttpLearningClient` to the running Google Cloud API and Supabase. The
`test:integration:cloud` command is an alias. Neither command runs mocked tests
or starts a local API. Both load the repository root `.env.cloud` automatically,
independent of the shell's working directory. This file is required and is the
sole source of live-test configuration; shell variables cannot override it.
The version-controlled `.env.cloud.example` is only a template and is never loaded.

Configure `API_BASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, and `CONFIRM_CLOUD_WRITE=true`. Missing configuration
fails the run instead of skipping it. The suite checks API health, signs in a
temporary learner, and verifies onboarding, baseline, mission/catalog, session
state, asynchronous feedback, retry, review, progress, settings and sign-out.
It advances only that temporary learner's generated review due dates to exercise
review immediately. Cleanup deletes the test account and its cascading data even
after a test failure. It uses real configured analysis services and may incur cost.
Speech transcripts are synthetic fixtures; physical microphone/WebRTC verification
still requires a device. Screen rendering assertions remain in unit tests.

## Standalone Android release APK

From the repository root, run `npm run android:release --workspace=@ai-tutor/mobile`.
The build reads `API_BASE_URL`, `SUPABASE_URL`, and the public `SUPABASE_ANON_KEY`
from `.env.cloud`. It enables the HTTP API and native realtime voice, disables
the E2E mode, and bundles JavaScript/assets in the APK. Users sign in with their
own account; server keys and pre-issued user tokens are not bundled.

The output is `dist/android/vmate-release.apk`, for ARM64 phones and x86_64
emulators running Android 7 or newer. It runs without Expo Go, Metro, or a PC
connection, but cloud features need internet access. The existing `.env.cloud`
points to the staging API, so this is a standalone staging build.

Release signing material is stored in the ignored `.android-signing/` directory.
Restore that directory from the secure backup before building; it must contain
`vmate-release.p12` and `credentials.json`. The build intentionally refuses to
create a replacement identity or fall back to the debug key. Every update for
`com.vmate.tutor` must use the established certificate (SHA-256
`2690ec766c27bdc3a6423db4463ae043bdbc45ca063e5fd5da1c677d65ed3e63`), or
Android will require users to uninstall the existing app and lose local data.

On Windows, the release script temporarily maps the repository to a free drive
letter while Gradle runs. This keeps React Native's generated C++ object paths
below Ninja's 260-character limit. The mapping is removed after success or
failure and does not change the checkout.
An existing installation signed with a different certificate (including a debug
build) must be removed before installing this release; removing an app deletes
its local app data.

The release script resolves the Android SDK from `ANDROID_HOME`,
`ANDROID_SDK_ROOT`, or the standard Windows `%LOCALAPPDATA%\Android\Sdk`
location. It also selects the repository-local JDK toolchain when available.
After the required mobile live integration gate passes, build from the repository
root:

```powershell
npm run test:integration --workspace=@ai-tutor/mobile
npm run android:release --workspace=@ai-tutor/mobile
```

Do not run `gradlew assembleRelease` directly: that bypasses versioning,
environment validation, release signing checks, Java selection, and the Windows
short-path workaround.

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

## Run with Android Studio

This repository includes a checked-in native Android project at `apps/mobile/android`. It uses an Expo development client because realtime voice depends on native WebRTC and is not supported by Expo Go.

The signed release command `npm run android:release --workspace=@ai-tutor/mobile`
increments both the semantic patch version and Android `versionCode` before every
build. It writes a versioned APK such as `dist/android/vmate-0.1.4-5.apk`, keeps
`dist/android/vmate-release.apk` as the latest-build alias, and records the result
in `dist/android/release.json`. Commit the updated `app.json` and `build.gradle`
with each release so future builds remain monotonic and Android accepts upgrades.

### Quick start: Android Studio simulated device

1. Open Android Studio.
2. Select **More Actions → Virtual Device Manager** from the welcome screen, or **Tools → Device Manager** when a project is open.
3. Click **+ → Create Virtual Device**.
4. Select a phone profile such as **Pixel 8**, then click **Next**.
5. Select a stable Google APIs system image, download it if necessary, and finish creating the device.
6. Click the device's **▶ Play** button and wait until the Android home screen is fully loaded.
7. In Android Studio, select **Open** and open:

   ```text
   C:\Data\ideas\german-tutor\apps\mobile\android
   ```

8. Wait for Gradle Sync to finish. In the top toolbar, select the running virtual device and the `app` run configuration.
9. In a PowerShell terminal at the repository root, configure the cloud API and start Metro:

   ```powershell
   $env:EXPO_PUBLIC_USE_HTTP_API = "true"
   $env:EXPO_PUBLIC_API_URL = "https://YOUR-CLOUD-RUN-SERVICE.run.app"
   $env:EXPO_PUBLIC_API_TOKEN = "YOUR_TEST_USER_ACCESS_TOKEN"
   $env:EXPO_PUBLIC_USE_REALTIME = "false"

   npm run start --workspace=@ai-tutor/mobile -- --clear
   ```

10. Return to Android Studio and click the green **▶ Run app** button. Android Studio builds the debug app, installs it on the simulated phone, and opens `vmate`.

For the first run, an easier equivalent is to start the simulated device in Android Studio and then run this from the repository root:

```powershell
npm run android --workspace=@ai-tutor/mobile
```

Expo detects the running Android Studio emulator, builds and installs the native development client, and starts Metro. After the first native build, keep Metro running and use Android Studio's **Run app** button or reload the app for normal TypeScript/UI development.

### Prerequisites

Install:

- Android Studio with its bundled JDK;
- Android SDK Platform and Build-Tools selected by the Gradle project;
- Android SDK Platform-Tools (`adb`);
- Android Emulator and at least one Android Virtual Device, or an Android phone with Developer options and USB debugging enabled.

In Android Studio, confirm these components under **Settings → Languages & Frameworks → Android SDK**. The official [Expo Android Studio emulator guide](https://docs.expo.dev/workflow/android-studio-emulator/) contains the current SDK/JDK setup details.

### 1. Install JavaScript dependencies

From the repository root:

```powershell
npm install
```

### 2. Open the native project

In Android Studio, select **Open** and choose this directory—not the repository root:

```text
C:\Data\ideas\german-tutor\apps\mobile\android
```

Wait for Gradle Sync and indexing to finish. Select the `app` run configuration. Do not accept an automatic Android Gradle Plugin upgrade unless the matching Expo SDK supports it.

### 3. Choose a target

For an emulator:

1. Open **Tools → Device Manager**.
2. Create or start an Android Virtual Device.
3. Select it in Android Studio's device selector.

For a physical phone:

1. Enable Developer options and USB debugging.
2. Connect and unlock the phone.
3. Accept the RSA debugging prompt.
4. Confirm that it appears with `adb devices`.

### 4. Configure the cloud API

Use a temporary ordinary Supabase test-user access token. Never use a service-role key in the mobile app. In a PowerShell terminal that will run Metro:

```powershell
$env:EXPO_PUBLIC_USE_HTTP_API = "true"
$env:EXPO_PUBLIC_API_URL = "https://YOUR-CLOUD-RUN-SERVICE.run.app"
$env:EXPO_PUBLIC_API_TOKEN = "YOUR_TEST_USER_ACCESS_TOKEN"

# First verify REST without WebRTC. Enable this later for real voice.
$env:EXPO_PUBLIC_USE_REALTIME = "false"
```

`EXPO_PUBLIC_*` values are included in the development JavaScript bundle. Use only short-lived test credentials and clear them when testing finishes.

### 5. Start Metro

From the same PowerShell terminal and repository root:

```powershell
npm run start --workspace=@ai-tutor/mobile -- --clear
```

Leave this terminal running. Metro serves the React Native JavaScript to the native development client.

### 6. Build and run from Android Studio

With Metro running, click Android Studio's green **Run app** button. Android Studio builds the `debug` variant, installs it on the selected emulator or phone, and launches `vmate`.

The equivalent one-command Expo workflow is:

```powershell
npm run android --workspace=@ai-tutor/mobile
```

Expo's local-build command performs the native compilation, installation, and Metro startup automatically. Use Android Studio when native debugging, Logcat, Gradle inspection, or emulator controls are needed; use the Expo command for the quickest normal development loop. See [Expo local app development](https://docs.expo.dev/guides/local-app-development/).

### 7. Enable and test realtime voice

After the REST workflow works, stop Metro, set realtime mode, and restart it:

```powershell
$env:EXPO_PUBLIC_USE_REALTIME = "true"
npm run start --workspace=@ai-tutor/mobile -- --clear
```

Grant microphone permission when Android requests it. Rebuild the native app only after changing native dependencies, Android configuration, or Expo config plugins; ordinary TypeScript/UI changes require only Metro reload.

### Troubleshooting

- **Android Studio cannot find the SDK:** configure the SDK under Android Studio settings and verify `apps/mobile/android/local.properties` points to the installed SDK. Do not commit machine-specific paths.
- **Device is missing:** run `adb devices`, unlock the phone, reconnect USB, and accept its debugging prompt.
- **Development client cannot reach Metro over USB:** run `adb reverse tcp:8081 tcp:8081`, then reload the app.
- **Emulator needs a service running on the development computer:** use `10.0.2.2` instead of `127.0.0.1`. This is unnecessary for the HTTPS cloud API because the emulator accesses it directly over the internet. See [Android emulator networking](https://developer.android.com/studio/run/emulator-networking-address).
- **Cloud API returns `401`:** refresh the Supabase user access token and restart Metro so the development bundle receives it.
- **Gradle changes are not reflected:** use **Build → Clean Project**, sync Gradle, and run again. Avoid deleting or regenerating the checked-in `android` directory because it may contain repository-specific native configuration.
- **REST works but voice does not:** confirm `EXPO_PUBLIC_USE_REALTIME=true`, microphone permission is granted, and the Cloud Run realtime endpoint/provider is configured.

When finished, clear the development credentials:

```powershell
Remove-Item Env:EXPO_PUBLIC_API_TOKEN
Remove-Item Env:EXPO_PUBLIC_API_URL
Remove-Item Env:EXPO_PUBLIC_USE_HTTP_API
Remove-Item Env:EXPO_PUBLIC_USE_REALTIME
```

### Persistent login

The mobile release stores its rotating Supabase refresh token in Expo SecureStore
(Android Keystore / iOS Keychain). Passwords and access tokens are not persisted.
Startup renews the session before opening the saved onboarding step or Today.
API requests renew expired access tokens through one shared refresh operation.
Network failures preserve the session and offer a startup retry; revoked sessions
require another login. Abmelden clears the saved session and query cache.
Android backup rules exclude SecureStore because its encryption key cannot be
restored onto another installation. Existing users must log in once after
upgrading from a release that did not save sessions.

### Android voice verification (0.1.3)

- Real HTTP sessions resume an owner-scoped active roleplay instead of violating
  the database's single-active-session constraint. Starting errors are visible,
  bounded by a request timeout, and retries reuse their idempotency keys.
- Production speech uses WebRTC microphone audio, never the demo transcripts.
  Provider speech boundaries supply duration; the API's classification supplies
  the turn count. Scenario roles, objectives, and limits come from authored JSON.
- The onboarding microphone check captures and plays back local audio, then
  deletes that temporary file. It is not yet a graded baseline assessment and
  submits zero verified speech seconds rather than inventing learning evidence.
- Android emulator verified: permission request, live recording duration/level,
  stopped-recording playback, and resumption of an existing cloud roleplay.
- Live WebRTC still requires server configuration work: the cloud handshake
  returns HTTP 500. A direct test of the locally configured OpenAI key against
  `https://eu.api.openai.com/v1/realtime/calls` returns HTTP 401:
  `This endpoint is only accessible by projects with geography restrictions enabled.`
  Model lookup succeeds, so key validity alone is not sufficient. Supply an
  EU-enabled project key and update the Cloud Run secret, then repeat the live
  voice test. Do not embed the provider key in the APK or silently change regions.
