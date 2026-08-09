# Cost, Metering & Monetization v1

**Status:** structure and enforcement decided; rate inputs must be measured before launch pricing

## 0. Why this document exists

The product's core interaction — realtime speech-to-speech German conversation — is the most expensive unit of work in the system, and the free tier gives it away. Nothing in the prior design baseline quantified it, and `docs/18-decision-backlog.md` §8 deferred it.

Worse, the chosen realtime topology creates an enforcement gap. ADR 006 routes audio **directly from the mobile client to the provider over WebRTC**; Cloud Run never sees the media. So the server cannot observe, throttle, or stop a speaking session in flight. Rate-limiting credential issuance (`docs/19-implementation-plan.md` Phase D step 6) bounds how many sessions start, not how many minutes they burn. §4 closes that gap.

---

## 1. Cost drivers

| # | Driver | Scales with | Notes |
|---|---|---|---|
| 1 | Realtime voice (audio in + audio out) | learner speaking minutes **and** tutor speaking minutes | dominant cost; tutor audio is billable but produces no learning evidence, which is why `docs/02-ai-tutor-behavior.md` §8 verbosity limits are also a cost control |
| 2 | Post-session analysis | one call per completed session | bounded by the token caps in `docs/14-ai-prompt-and-output-contracts.md` §8 |
| 3 | Retry assessment | one small call per session | negligible per session, non-negligible at scale |
| 4 | Baseline assessment | one call per new user | one-off |
| 5 | Push notifications | one per active user per day | effectively free via Expo/FCM/APNs |
| 6 | Cloud Run | requests, not audio, in the D1 topology | small; keep `min-instances` low but non-zero to avoid cold-start latency on session creation |
| 7 | Supabase Postgres + Storage | rows and audio-day storage | audio cost is bounded by next-day deletion (FR-15) |
| 8 | Object egress | signed-URL audio downloads | avoid client re-download of audio |

Item 1 dominates by roughly an order of magnitude. Treat every other line as noise until item 1 is measured.

---

## 2. Cost model

Symbolic, so it survives provider price changes. Fill the rate table from the provider's current pricing page and record the date; do not copy rates from memory or from this document.

```text
Let
  L  = learner speaking minutes in a session          (metered, doc 15 §2.4)
  T  = tutor speaking minutes in a session
  R  = L + T = total realtime audio minutes
  r_in  = provider price per minute of audio input
  r_out = provider price per minute of audio output
  A   = analysis cost per session   (input tokens x rate_in + output tokens x rate_out)
  Y   = retry-assessment cost per session
  S   = sessions per active user per week

Cost per session      C_s = L * r_in + T * r_out + A + Y
Cost per active user  C_u = S * C_s   (per week)
Cost per learner-minute of value:  C_s / L
```

`C_s / L` is the number that matters. It is not `C_s / R`: tutor audio is cost without learning value, so the ratio `T / L` is a direct efficiency lever.

### 2.1 Rate table (fill before pricing decisions)

| Symbol | Value | Source | Date recorded |
|---|---|---|---|
| `r_in` | *to measure* | provider pricing page | |
| `r_out` | *to measure* | provider pricing page | |
| analysis input rate | *to measure* | provider pricing page | |
| analysis output rate | *to measure* | provider pricing page | |
| measured `T / L` ratio | *to measure* | Milestone 0 telemetry | |
| measured analysis tokens/session | *to measure* | Milestone 0 telemetry | |

### 2.2 Worked example — method, not a forecast

With **assumed** placeholder rates `r_in = r_out = X` per audio minute, an 8-minute session where the learner speaks 3.5 minutes and the tutor speaks 2.5 minutes (`T/L = 0.71`, the target ceiling):

```text
C_s ≈ 6.0 * X + A + Y
C_s / L ≈ (6.0 * X + A + Y) / 3.5 ≈ 1.71 * X + (A + Y) / 3.5
```

Free tier at 15 learner-minutes per week therefore costs about `15 * (1.71X + …)` per free user per week, **whether or not that user ever converts**. Substituting real rates into that expression is a Milestone 0 exit task, and the result determines whether the free allowance survives at 15 minutes.

### 2.3 Efficiency levers, cheapest first

1. **Cap tutor verbosity.** ~35 words per turn (`docs/14-ai-prompt-and-output-contracts.md` §3) and `max_output_tokens` in the session config. Directly cuts `T`.
2. **Cap session duration.** `completionConditions.maxDurationSeconds` per Scenario.
3. **End the scene when objectives are met.** Do not let a satisfied Scenario drift into open chat.
4. **Push-to-talk for the free tier** if realtime economics do not hold. Same normalized utterance boundary, materially different cost profile, and already a required fallback.
5. **Self-hosted STT/TTS** for the free tier (`faster-whisper` + Piper) — trades per-request fees for compute and operations, as `docs/00-product-spec.md` §16 already warns. Benchmark-gated.
6. **Small model for retry assessment.** Already specified.
7. **Cache the analysis call** on replay via the `analysisVersion` idempotency key — a retried Cloud Task must not pay twice.

---

## 3. Budget targets and alerts

Set as ratios so they survive price changes:

| Target | Value |
|---|---|
| `T / L` | ≤ 0.8 (alert above 1.0 — the tutor is talking more than the learner, which breaks both pedagogy and unit economics) |
| Analysis cost share of `C_s` | ≤ 15 % |
| Free-user weekly cost | ≤ 1/6 of the Pro monthly net price |
| Gross margin on Pro at the median Pro user's usage | ≥ 60 % |
| Cost per completed session | tracked as a first-class dashboard metric alongside latency |

Alerts: per-user daily provider spend above 3× the median, any single session above 2× `maxDurationSeconds` worth of billable audio, and daily total spend above a configured ceiling. The last one triggers automatic degradation to push-to-talk rather than a hard outage.

---

## 4. Metering and enforcement under D1

The client sends media directly to the provider. OpenAI client-secret expiry controls when a secret may create a session; it does not terminate an established session, and a secret may create multiple sessions while valid. The documented Realtime session schema does not provide the assumed hard maximum-duration field. Phase 1 therefore does **not** claim hostile-client enforcement of speaking-minute ceilings or authoritative per-session provider reconciliation.

### 4.1 Pre-session admission

`POST /v1/scenario-sessions/{id}/realtime-call` initializes WebRTC through OpenAI's unified `/v1/realtime/calls` interface: the app sends its SDP offer to Cloud Run, Cloud Run combines it with the trusted session configuration, and returns the SDP answer. Cloud Run remains in the initialization path but not the media path. It refuses unless all of:

1. the learner has remaining Scenario-session entitlement for the current window;
2. the learner has no other session in `roleplay_active` (single active session per user, enforced by a partial unique index);
3. the per-user issuance rate limit passes (10 per hour, 40 per day) and the per-IP limit passes;
4. the account is not flagged for abnormal issuance or aggregate provider spend.

The trusted configuration includes `max_output_tokens` and an application `clientSessionTargetSeconds = min(scenario.maxDurationSeconds, 900)`. The target drives the UI timer and normal client shutdown; it is not described as a security boundary.

### 4.2 Session initialization and identifiers

- The standard provider key remains only on Cloud Run; the app never receives it or a reusable client secret.
- Cloud Run records each initialization attempt and associates the returned opaque provider call/session handle with `scenarioSessionId` server-side.
- Provider configuration contains no email, auth user ID, or raw internal UUID; use a privacy-preserving safety identifier where supported.
- The app cannot override instructions, model, tools, voice, output-token cap, or session metadata supplied by the trusted initialization request.
- If a future provider exposes supported sideband termination or session-bound usage APIs, add them behind the adapter and promote minute enforcement only after contract tests prove the behavior.

### 4.3 In-session reporting

The client posts a heartbeat every 15 seconds with cumulative learner/tutor audio seconds and turn count. It also relays finalized provider events needed for the learning transcript. Heartbeats are advisory, monotonic, and clamped.

Missing heartbeats for 60 seconds mark the session `suspect_unreported`. This is an operational-quality flag, not proof of abuse. The normal app stops media at `clientSessionTargetSeconds`; a modified or crashed client may not.

### 4.4 Post-session settlement

The server applies the deterministic classifier in `docs/13-learning-rules.md` §2 to finalized utterance metadata and records its `sourceTrust`. Settlement writes one append-only `usage_ledger` row per session with learner/tutor seconds, estimated billable seconds, `clientSessionTargetSeconds`, and source. These values support learning analytics and cost estimation; client-relayed rows are not authoritative billing evidence against a hostile client.

### 4.5 Cost reconciliation

A Cloud Scheduler job compares provider usage at the finest granularity the provider's supported usage API actually supplies against aggregate internal estimates. Do not claim per-session reconciliation unless the provider exposes a stable session identifier in that API. Aggregate divergence is an operations/cost alert. Per-user enforcement remains session-count based until a trusted session-duration signal and termination control are available.

### 4.6 Enforcement summary

| Threat | Control |
|---|---|
| Learner exceeds provisional minute target | normal client timer stops; no hostile-client guarantee; launch entitlement uses session count |
| Client crashes without reporting | mark suspect, close application state, include aggregate spend in operations review |
| Client tampers with heartbeats | heartbeats and client-relayed utterance timing remain explicitly non-authoritative |
| Provider credential exposure | app receives no reusable secret under unified initialization; rotate backend key if exposure occurs |
| Many parallel sessions | single active session index + issuance rate limits |
| Hot mic / idle open session | 90 s per-utterance cap, `maxDurationSeconds`, silence-based provider turn detection |
| Sustained abuse | issuance limits and aggregate spend alerts block new sessions; degrade to push-to-talk if required |

---

## 5. Entitlements

### 5.1 Tiers

| | Free | Pro |
|---|---|---|
| Meaningful speaking minutes | measured, provisional soft target only | measured for fair-use and cost analysis |
| Scenario sessions | 3 per rolling 7 days | fair use; exact launch limit set after Milestone 0 |
| Review and Daily Mission | unlimited | unlimited |
| Feedback history | last 7 days | full |
| Progress detail | week view only | full trends and CEFR-aligned estimate |
| Scenario catalog | launch subset (≥ 1 per launch family) | full catalog |
| Voice mode | realtime while economics hold; push-to-talk otherwise | realtime |

No coin or minute-pack accounting (`docs/00-product-spec.md` §18). Windows are rolling, not calendar, so a learner who joins mid-week is not shortchanged.

### 5.2 Model

```text
entitlements(user_id pk, tier, source, current_period_start, current_period_end,
             speaking_seconds_soft_limit, session_limit, window_kind, status, updated_at)
usage_ledger(id, user_id, scenario_session_id, source, learner_speaking_seconds,
             tutor_speaking_seconds, billable_audio_seconds, client_session_target_seconds,
             window_start, window_end, created_at)
```

Remaining session allowance is a query over completed/admitted sessions for the current window, never a mutable counter. The usage ledger remains append-only for analytics and cost estimation. A speaking-seconds soft limit may be populated after Milestone 0 but is not enforced as a secure entitlement under D1.

### 5.3 Exhaustion behavior

At zero remaining Scenario sessions: review, Daily Mission, feedback history, and progress stay available. Scenario start is blocked with a plain statement of what resets and when, plus the upgrade option. No countdown pressure or shame copy.

A session already admitted is not revoked by a later entitlement change. The normal app ends at its configured target duration.

---

## 6. Billing

- Native store purchases only: StoreKit 2 on iOS, Google Play Billing on Android. Store rules require it for digital subscriptions, and it avoids handling payment data (`docs/16-compliance-and-data-protection.md` §4).
- Purchase abstraction: RevenueCat, or direct store server notifications if the dependency is unwanted. Either way the client never grants entitlement.
- Entitlement is granted **only** by a server-verified receipt or a store server notification, written through an idempotent webhook handler keyed on the store transaction ID.
- Handle the full lifecycle: purchase, renewal, grace period, billing retry, cancellation, refund/chargeback, upgrade/downgrade proration, family sharing if enabled, and sandbox purchases (which must never grant production entitlement).
- Reconcile entitlements against the store daily; a lapsed subscription that failed to notify must downgrade.
- Store no card data, no billing address. The stores hold the payment relationship.
- Provisional price points remain unset in this document deliberately: set them after §2.1 is filled and the measured `C_s / L` is known.

---

## 7. Pre-launch checklist

1. Fill §2.1 from Milestone 0 telemetry and current provider pricing, with dates.
2. Confirm `T / L` ≤ 0.8 under the shipped verbosity caps.
3. Compute `C_s / L`; decide whether the free tier stays realtime or moves to push-to-talk.
4. Inventory supported provider session controls and usage granularity; do not infer controls from secret expiry.
5. Test repeated SDP initialization, parallel-session attempts, modified-client heartbeats, and client timer bypass.
6. Compare aggregate provider usage with internal estimates and document the available reconciliation granularity.
7. Load-test the daily spend ceiling and the automatic degradation path.
8. Confirm restore-purchases, refund, and cancellation flows against store sandboxes.
