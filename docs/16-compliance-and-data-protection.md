# Compliance & Data Protection v1

**Status:** engineering baseline. Not legal advice — every item marked **[legal review]** needs qualified counsel in the served markets before public launch.

## 0. Why this is a launch blocker

The target segment is Chinese-speaking adults **living in Germany** (`docs/00-product-spec.md` §2.1). The product records their voice, transcribes it, and stores derived profiles. That places it squarely under the GDPR, with a German-resident data-subject population, from the very first external tester.

`docs/09-privacy-and-trust.md` states the right principles — learning-only memory, next-day audio deletion, minimized model context. This document turns those principles into the concrete obligations, regions, records, and workflows that must exist in code and in operations.

---

## 1. Roles and scope

| Role | Party |
|---|---|
| Controller | the product operator (legal entity to be registered) **[legal review]** |
| Processors | Supabase (database, auth, storage), Google Cloud (Cloud Run, Tasks, Scheduler, logging), the realtime voice/LLM provider, Expo/APNs/FCM (push), the analytics vendor, the billing-abstraction vendor if used |
| Sub-processors | each processor's own list, to be reviewed and monitored |
| Data subjects | learners (adults only, see §8) |

A signed Data Processing Agreement is required with **every** processor before any real user data reaches it. A processor without a DPA in place cannot be used with production data, including during private beta — beta testers are real data subjects with full rights.

---

## 2. Region and data residency

| Component | Decision | Note |
|---|---|---|
| Supabase project region | EU — Frankfurt (`eu-central-1`) | must be chosen at project creation; it cannot be changed later without a migration |
| Cloud Run region | `europe-west3` (Frankfurt) or `europe-west4` | co-locate with the database to keep latency and transfers inside the EU |
| Cloud Tasks / Scheduler | same region as Cloud Run | |
| Object storage (audio) | same Supabase EU project | |
| Logging and metrics | EU region; no raw transcript or audio in logs (§6) | |
| Realtime voice / LLM provider | **verify** EU processing availability, zero-retention or minimum-retention configuration, and DPA terms before launch | if EU processing is unavailable, a third-country transfer mechanism is required |
| Analytics | EU-hosted, or self-hosted in the same EU project | |

**Third-country transfers.** If any processor processes in the United States, the transfer needs a valid mechanism — adequacy decision participation or Standard Contractual Clauses plus a transfer impact assessment. **[legal review]** Record the outcome per processor; do not assume a vendor's marketing page settles it.

The realtime provider is the highest-risk item here, because it receives raw voice. Verify, in writing: processing location, retention period for audio and transcripts, whether inputs are used for training (must be off), and the DPA's sub-processor terms.

---

## 3. Legal bases

| Processing purpose | Basis | Notes |
|---|---|---|
| Account creation, authentication | Art. 6(1)(b) contract | |
| Delivering speaking practice, feedback, learner-state updates | Art. 6(1)(b) contract | this is the service the learner asked for |
| Voice capture and transcription for that purpose | Art. 6(1)(b) contract | with transparent notice at first recording |
| Raw audio retention **beyond** the default next-day deletion | Art. 6(1)(a) consent | opt-in only, revocable, never pre-selected |
| Daily proactive notifications | Art. 6(1)(a) consent | separate from OS permission; both required |
| Product analytics and A/B experiments | Art. 6(1)(a) consent, or Art. 6(1)(f) for strictly necessary aggregate counts **[legal review]** | no analytics SDK fires before the choice |
| Model-quality evaluation using learner data | Art. 6(1)(a) consent | see §7 |
| Security, abuse prevention, spend protection | Art. 6(1)(f) legitimate interests | document the balancing test |
| Billing and tax records | Art. 6(1)(c) legal obligation | store handles payment data |

### 3.1 Special categories (Art. 9)

Two exposures need explicit assessment **[legal review]**:

1. **Health data in roleplay.** The doctor Scenario invites symptom descriptions. Mitigation: this content lives only in transcript/audio source data under short retention, is excluded from learner memory by the deny patterns in `docs/14-ai-prompt-and-output-contracts.md` §7, and the Scenario briefing tells the learner to use invented, not real, medical details. Add that instruction to the doctor Scenario's briefing copy.
2. **Voice as biometric data.** Voice is Art. 9 biometric data only when processed *for the purpose of uniquely identifying* a person. This product processes voice for transcription and pedagogy, never for speaker identification or verification, and must never add voice-based identification, speaker enrolment, or voiceprint features without a fresh assessment. Record that purpose limitation explicitly, and do not describe any feature as "recognizing who is speaking".

---

## 4. Records of processing (RoPA)

Maintain this table as a living document; it is what a supervisory authority asks for first.

| Data category | Examples | Purpose | Basis | Retention | Location |
|---|---|---|---|---|---|
| Account identity | email, auth ID, locale | account, login | contract | life of account + 30 d | Supabase EU |
| Learner settings | goal, level, correction mode, window, notification prefs | personalization | contract | life of account | Supabase EU |
| Raw learner audio | utterance recordings | transcription, pronunciation evidence | contract (longer retention: consent) | **deleted next calendar day** by default | Supabase Storage EU |
| Transcripts | learner and tutor turns | feedback, evidence, dispute handling | contract | 90 days, then delete or anonymize | Supabase EU |
| Derived learning state | skill state, error patterns, vocabulary state, evidence | adaptive learning | contract | life of account | Supabase EU |
| Session history | sessions, missions, feedback, reviews | progress, continuity | contract | life of account | Supabase EU |
| Assessments | baseline and checkpoint estimates | level estimation | contract | life of account | Supabase EU |
| AI execution audit | prompt/model version, latency, tokens, status | quality, cost, debugging | legitimate interests | 180 days | Supabase EU |
| Usage ledger | speaking seconds, billable audio | entitlements, billing accuracy | contract | 24 months | Supabase EU |
| Quarantined AI output | rejected candidates + reason | model-quality review | legitimate interests | 90 days | Supabase EU |
| Analytics events | event name, properties, pseudonymous ID | product improvement | consent | 14 months | EU analytics |
| Push tokens | device token | notification delivery | consent | until revoked or 90 d inactive | Supabase EU |
| Subscription state | tier, period, store transaction ID | entitlement | contract / legal obligation | 10 years for tax records **[legal review]** | Supabase EU |
| Support correspondence | messages | support | contract / legitimate interests | 24 months | support tool |
| Operational logs | request IDs, error traces | reliability, security | legitimate interests | 30 days | Google Cloud EU |

---

## 5. Data minimization in practice

- **Provider context minimization** is already specified: caps in `docs/16` §2, no cross-session transcripts, no personal facts. This is a GDPR obligation, not only an architectural preference.
- **No user identifiers in provider payloads.** The realtime session config carries an opaque session-scoped handle, never a user ID, email, or scenario-session UUID (`docs/16` §3.3). A provider-side breach must not link audio to an account.
- **Pseudonymous analytics ID**, distinct from the auth user ID, resettable by the learner.
- **No IP-based geolocation profiling.** IP is used for rate limiting only and is not stored beyond the log retention window.
- **Learner memory scope** is enforced by the deny patterns of `docs/16` §7 plus the learning-only schema. A private fact appearing in a transcript is source data, not memory (`docs/03-learner-memory.md` §3).

---

## 6. Logging rules

Never logged, in any environment: audio bytes, audio URLs with valid signatures, full transcripts, provider API keys, SDP payloads, Supabase privileged database credentials, JWTs, email addresses, push tokens, store receipts.

Logged: request ID, pseudonymous user reference, session ID, event name, durations, counts, error codes, prompt/model/schema versions.

Transcript text may appear in a log only in a dedicated debug mode that is off in production, requires an explicit operator action, is time-boxed, and is recorded in an access audit. Redaction is implemented as an allowlist serializer, not a regex over free-form strings — a deny-list redactor eventually leaks.

---

## 7. Retention and deletion mechanics

### 7.1 Audio

Default: delete on the next calendar day after capture (FR-15). Implementation:

- every `audio_assets` row carries `deletion_due_at`, computed at creation from the learner's retention setting, and a snapshot of the policy that produced it;
- a Cloud Scheduler sweep enqueues idempotent Cloud Tasks deletions; each attempt is recorded with its outcome, and the record retains no audio content;
- deletion covers the primary object plus every documented derivative and cache; the derivative inventory is maintained in the runbook and reviewed whenever a new processing step is added;
- failures retry with backoff and raise an alert after 3 attempts; `deletion_failed` is an operational incident, not a silent state;
- deleting audio never deletes transcripts or learning evidence, and the UI says so plainly (`docs/11-ux-flows.md` §15);
- the UI must not claim provider-side deletion unless the provider's configuration or contract actually supports it (`docs/03-learner-memory.md` §3).

If audio needed for pending analysis has already been deleted, the pipeline fails safely and fabricates nothing (`docs/03-learner-memory.md` §3).

### 7.2 Transcripts

90 days, then delete. Derived learning evidence survives, since it no longer contains the utterance text beyond the short quoted forms in feedback items. Learners get a separate control for transcript deletion.

### 7.3 Account deletion

One user action, executed within 30 days, targeted at 7:

1. immediate: revoke sessions, block login, stop notifications, cancel scheduled jobs for the user, block realtime credential issuance;
2. delete audio objects and rows; delete transcripts, messages, conversations;
3. delete learning state, evidence, patterns, vocabulary state, sessions, missions, reviews, assessments, push tokens, analytics identity mapping;
4. retain only what law requires — billing/tax records — in a minimized, separately access-controlled form **[legal review]**;
5. write a deletion audit record containing the user's ID, timestamps, and per-category counts, and nothing else;
6. propagate deletion requests to processors that hold copies, and record their confirmations;
7. confirm to the learner by email when complete.

Test this end to end in staging with a seeded account, asserting zero remaining rows per category (`docs/19-implementation-plan.md` Phase C step 7 and Phase H step 7).

### 7.4 Learning-history reset

Distinct from account deletion: clears learner memory and history while keeping the account. Must not silently delete account data, and must warn that adaptive recommendations will restart from onboarding state.

---

## 8. Data-subject rights

| Right | Implementation | Target |
|---|---|---|
| Access (Art. 15) | in-app export producing machine-readable JSON of profile, learning state, session history, and feedback | 7 days, max 30 |
| Rectification (Art. 16) | edit profile/goals; dispute a correction via `not_an_error`, which marks evidence disputed (`docs/13-learning-rules.md` §5.4) | immediate |
| Erasure (Art. 17) | §7.3 | 7 days, max 30 |
| Restriction (Art. 18) | account flag that suspends analysis and learner-state writes while preserving data | 7 days |
| Portability (Art. 20) | same export as access, JSON | 7 days |
| Objection (Art. 21) | withdraw analytics/evaluation consent; opt out of notifications | immediate |
| Withdraw consent (Art. 7(3)) | per-purpose toggles in settings; withdrawal is as easy as granting | immediate |
| Automated decision-making (Art. 22) | the level estimate and recommendations have no legal or similarly significant effect; still disclose that estimates are automated, show the "Why this?" reasoning, and let the learner dispute an assessment | disclosure at onboarding |

Operational requirements: a documented identity-verification step that does not collect new identity documents, a single intake path (in-app plus a published contact address), a request log with timestamps and outcomes, and a 72-hour personal-data-breach notification runbook naming the responsible person **[legal review]**.

---

## 9. Consent and disclosure UX

- **First recording.** Before the first microphone use, a plain-language notice: what is recorded, that a third-party provider processes the audio, that raw audio is deleted the next day by default, and what is kept. Non-blocking, per `docs/11-ux-flows.md` §2, but it must precede the first capture, not follow it.
- **Notifications.** Separate in-app consent plus the OS permission. Denying either means no notifications.
- **Analytics.** A genuine choice with equally weighted accept/decline actions. No SDK initialization and no event queueing before the choice is made.
- **Longer audio retention.** Explicit opt-in with a confirmation step; never bundled with another setting; always revocable, and revocation triggers deletion of the already-retained audio.
- **Copy rules.** Never claim an official CEFR level, exam equivalence, or certification (decision backlog §10). Say "estimated" or "CEFR-aligned practice". Never imply deletion the system does not perform.
- **Language.** Notices use the learner's single selected support language when
  that legal-notice translation is available. Chinese is the default; German is
  the authoritative fallback. Selecting English, French, or another language
  does not imply that every legal notice has already been translated.
- Required published documents before public launch: Privacy Policy, Terms of Service, Imprint (§ 5 TMG / DDG for a German-facing operator), subscription terms including the statutory withdrawal right, and a processor list. **[legal review]**

---

## 10. Children

Adults only. Minimum age 16 in the EU (some member states set 13–16) **[legal review]**. Implementation: an age self-declaration at signup, terms restricting use to adults, no child-directed design or marketing, and no attempt to profile age.

If an account is discovered to belong to a child, suspend and delete it. Any future child-learning product needs a separate privacy, safety, and parental-consent design (`docs/09-privacy-and-trust.md` §6) — Phase 1 policy does not transfer.

---

## 11. Store compliance

- **Apple App Privacy** declarations must match reality: audio data, usage data, identifiers, purchases; declare linkage and tracking accurately. Voice recordings and their handling must be disclosed.
- **Google Play Data Safety** form, plus the Play Health/Sensitive-data declarations if the medical Scenario is judged to touch them.
- Microphone purpose strings (`NSMicrophoneUsageDescription`) must state the learning purpose specifically.
- Account deletion must be reachable **in-app** — both stores require it for apps with account creation.
- Subscription disclosures: price, period, renewal terms, and restore-purchases, all before purchase.
- No third-party tracking SDK without App Tracking Transparency where applicable; the design avoids tracking entirely, which is the simpler path.

---

## 12. Security controls mapped to obligations

Beyond `docs/07-platform-architecture.md` §12:

- RLS enabled and adversarially tested for direct authenticated Supabase access. Privileged backend/background credentials are least-privilege, server-only, and explicitly recognized as bypassing client RLS guarantees.
- Realtime initialization: SDP passes through the authenticated backend to the provider's unified call endpoint; the app receives no standard provider key or reusable client secret (`docs/15-cost-metering-and-monetization.md` §4.2).
- Signed URLs for private audio: 5 minutes maximum, single purpose.
- Secrets in Secret Manager, injected at runtime, never in images, repos, or mobile bundles; quarterly rotation and rotation on any suspected exposure.
- Least-privilege service accounts, separated per function: API, task handler, deletion worker.
- Encryption in transit everywhere; platform encryption at rest; database backups encrypted, retention documented, and restore tested (Phase H step 7).
- Access to production data requires named accounts, MFA, and an access audit trail; ad-hoc production queries against learner data are logged.
- Dependency audit and lockfile enforcement in CI (`docs/19-implementation-plan.md` Phase A step 4).

---

## 13. Pre-launch compliance checklist

1. Legal entity registered; controller identity settled. **[legal review]**
2. DPAs signed with every processor, including the voice provider, before any real user data.
3. Supabase project created in the EU region (unchangeable later — verify before the first migration runs).
4. Voice-provider processing location, retention, and training-opt-out confirmed in writing.
5. Transfer mechanism documented per non-EU processor. **[legal review]**
6. RoPA (§4) complete and reviewed.
7. Privacy Policy, ToS, Imprint, subscription terms published and linked in-app. **[legal review]**
8. Consent flows implemented per purpose, with withdrawal as easy as granting.
9. Export, deletion, and reset flows implemented and tested end to end in staging.
10. Retention jobs proven idempotent and audited, including the derivative inventory.
11. Log redaction verified by an allowlist serializer test, plus a manual sweep of staging logs.
12. Breach-response runbook written, owner named, 72-hour path rehearsed.
13. Store privacy declarations completed and matched against the actual data flows.
14. Age gate and adults-only terms in place.
15. Copy audit: no certification claims, no false deletion claims, no shame-based notification language.
