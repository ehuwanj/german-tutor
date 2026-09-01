# Release-readiness audit — 2026-09-01

## Verdict

- **First vertical slice:** code-complete locally; REST lifecycle verified on staging.
- **Private device testing:** ready for Android/iPhone development builds, with the caveats below.
- **Public App Store / Play release:** **blocked**.

## Verified evidence

| Gate | Result |
| --- | --- |
| Required docs, 40 Scenarios, 40 skills, 35 expressions, prompts, OpenAPI | PASS |
| TypeScript, ESLint, Prettier | PASS |
| Application/unit tests | PASS |
| PostgreSQL migrations and integration tests | PASS — 8 SQL files, 23 DB tests |
| Full workspace build and Expo web export | PASS |
| Fast learning evaluation | PASS — 20/20 schema/privacy/quality fixture gates |
| Staging liveness, readiness, OpenAPI | PASS — HTTP 200 |
| Staging REST lifecycle with Supabase and configured live analysis provider | PASS — 6/6 |
| Actual mobile `HttpLearningClient` through staging asynchronous feedback | PASS — 1/1 |
| Live WebRTC voice on physical Android and iPhone | NOT VERIFIED |
| Local Supabase RLS/storage gate | BLOCKED by local Supabase gateway health timeout |
| Production dependency security audit | BLOCKED — 4 high and 13 moderate transitive findings remain |

The cloud suites create isolated synthetic Supabase users and delete them in
`afterAll`. No service-role key is sent to the application API.

## Fixed during this audit

1. Mobile command requests no longer declare JSON content when they have no
   body; Fastify rejected the previous requests before route execution.
2. Mobile `204 No Content` responses are no longer parsed as JSON, fixing
   feedback rating and review-attempt submissions.
3. Mobile feedback waits for asynchronous cloud analysis with a bounded timeout.
4. The mobile lifecycle now opens retry only after feedback exists, matching the
   deployed state transition order.
5. Mobile API failures retain the HTTP status, normalized code, and request ID
   for support diagnostics.
6. Added a guarded mobile-to-cloud integration test that covers onboarding,
   baseline, mission, session creation, spoken turns, live analysis feedback, and
   feedback rating.
7. Applied npm's non-breaking audit remediation; the direct Kysely high-severity
   advisories are resolved by `kysely@0.28.17`.

## Public-release blockers

### Product functions not complete in the mobile application

- Real sign-up/sign-in/session refresh/sign-out is absent. The current client
  reads an `EXPO_PUBLIC_API_TOKEN`, which is development-only and must not ship.
- Account deletion, learner-memory controls, and audio-retention settings have no
  mobile UI.
- Push permission, push-token registration, notification preferences, quiet
  hours, and notification deep links have no mobile implementation.
- Entitlements are a static API response; subscription/paywall and authoritative
  usage enforcement are not implemented.
- Baseline capture submits a duration only; it does not record and assess an
  actual baseline audio/transcript sample.
- Scenario briefings, roles, objectives, and tutor labels remain hard-coded to
  the apartment scenario because recommendation responses do not expose the full
  briefing contract.
- Practice category chips are visual only; filtering is not implemented.
- Loading/error/retry/offline handling is incomplete across several screens.
- Physical-device realtime voice, interruption, reconnect, microphone denial,
  background/foreground recovery, and metering have not been verified on both
  platforms.

### Operations, compliance, and stores

- No completed backup/restore and migration rollback exercise is recorded for
  staging.
- No load, duplicate-task, notification, retention sweep, or account-deletion
  staging proof is recorded.
- No German-proficient pedagogical/manual voice review is recorded.
- Legal/DPA, privacy-policy URL, terms, support URL/contact, App Store privacy
  declarations, Play Data Safety form, screenshots, final icon/splash assets,
  store copy, pricing, and review credentials are absent.
- No signed Android AAB or iOS archive/TestFlight result was produced in this
  audit; store credentials were intentionally not assumed.
- `npm audit --omit=dev` still reports four high-severity transitive
  `image-size`/Metro findings and thirteen moderate Expo toolchain findings. The
  suggested forced remediation would install incompatible older Expo packages,
  so it was not applied.

## Next release gate

Treat the current build as an internal technical alpha. Before private beta,
implement production authentication, complete scenario briefing data, and run a
real voice loop on one Android phone and one iPhone. Before public release,
complete every product, compliance, operations, security, and store blocker
above, then rerun all local and guarded cloud gates.
