# Operations & Content Workflow v1

Covers the remaining gaps between the design baseline and buildable work: notification scheduling, content authoring, evaluation mechanics, analytics schemas, localization, and the mapping from roadmap milestones to implementation phases.

---

## 1. Roadmap ↔ implementation phase mapping

`docs/10-mvp-roadmap.md` describes product milestones; `docs/19-implementation-plan.md` describes engineering phases. They were never cross-referenced, which makes "are we on track" unanswerable.

| Milestone | Phases | Gate to exit |
|---|---|---|
| M0 — prototype | A (partial), E (spike), F (manual) | voice latency tolerable, feedback useful in manual review, ≥ 4 spoken turns reliable, cost inputs measured for `docs/17` §2.1 |
| M1 — vertical learning slice | A, B, C, D, E, F, G | second session provably influenced by the first (`docs/13-learning-rules.md` §11 invariant 10) |
| M2 — daily habit loop | H (missions, notifications, jobs) | one mission per learner local date, no duplicate or cross-timezone sends, measurable notification-to-speaking conversion |
| M3 — private beta | H (observability, evaluation), reviewed subset of the 40 authored Scenarios, dispute controls | dispute rate within threshold, golden-set scores recorded, D7 and speaking frequency justify launch, DPAs signed (`docs/18` §13) |
| M4 — public MVP | hardening, paywall, store readiness | `docs/18` §13 checklist complete, `docs/17` §7 checklist complete, all 40 Scenarios across eight launch domains reviewed |

Sequencing rule: no phase starts before the phase it depends on has passing tests. Phases B and C may run in parallel; E and F may not (F consumes E's normalized utterances).

---

## 2. Notification scheduling design

Requirement (`docs/10-mvp-roadmap.md` M2): "no duplicate/spam behavior across time zones". That needs an algorithm, not a feature list.

### 2.1 Model

Store on the learner profile: `timezone` (IANA, e.g. `Europe/Berlin`), `windowKind` (`morning` | `lunch` | `evening` | `custom` | `none`), `customLocalTime`, `quietHoursStart` / `quietHoursEnd` (default 22:00–08:00 local), `notificationsEnabled`, `consecutiveIgnores`.

Window defaults: morning 08:00, lunch 12:30, evening 19:00 local.

Push tokens live in a separate table, many per user (multi-device), each with `platform`, `lastSeenAt`, and `invalidatedAt`.

### 2.2 Algorithm

A Cloud Scheduler job runs **every 15 minutes** — not once daily, because a daily job cannot serve all time zones:

1. Compute the UTC window `[now, now + 15 min)`.
2. Select learners whose next send time falls inside it: `notificationsEnabled = true`, `windowKind != 'none'`, target local time inside the window, current local time outside quiet hours, and no `notification_sends` row for `(userId, localDate, kind='daily_mission')`.
3. For each, ensure a `DailyMission` exists for that learner's local date (create it if the scheduled planner has not yet run), then enqueue one Cloud Task per learner.
4. The task handler inserts `notification_sends` **first**, with a unique constraint on `(user_id, local_date, kind)`. A conflict means another delivery already happened — the handler returns success and sends nothing. This is the duplicate guard, and it works under at-least-once delivery because the uniqueness lives in the database, not in the scheduler.
5. Send to all valid push tokens for the user; a `DeviceNotRegistered` response invalidates that token.
6. Record delivery outcome on the same row.

### 2.3 Correctness details

- **Local date** is computed in the learner's IANA timezone, never from a UTC date. It is the idempotency dimension.
- **DST** is handled by the timezone library, not by offsets. A spring-forward day may skip the target hour; the selection uses "local time inside the 15-minute window", so a skipped hour yields no send that day rather than a double send. A fall-back day could match twice — the unique constraint absorbs it.
- **Timezone change** by the learner recalculates the next send. If a notification already went out for the new local date, no second one is sent.
- **Quiet hours** spanning midnight are evaluated as a wrapped interval.
- **Cadence reduction**: 3 consecutive un-opened notifications drop cadence to every other day; 6 drop it to weekly and surface an in-app prompt to change the time or turn reminders off. Opening one resets `consecutiveIgnores` to 0. Never escalate frequency (`docs/05-daily-engagement.md` §5).
- **Deep link** carries the mission ID and opens the briefing directly (`docs/11-ux-flows.md` §12). A stale mission ID (a new local date has begun) resolves to today's mission rather than an error.
- **One proactive notification per learner per local date**, maximum. Transactional notifications (deletion complete, subscription problem) are separate and uncapped, but must never be used for engagement.

### 2.4 Tests

Golden cases: `Europe/Berlin` DST spring-forward and fall-back days, `Asia/Shanghai`, a UTC+13 zone, a learner who changes timezone mid-day, a duplicate task delivery, an invalidated token, quiet hours crossing midnight, and a learner with `windowKind = 'none'`.

---

## 3. Content authoring and seeding

### 3.1 Authoring flow

1. Author writes or edits `content/scenarios/{scenarioKey}.v{n}.json` against the schema in `docs/04-scenario-system.md` §2.
2. `npm run validate:content` must pass: required fields, filename matches key and version, CEFR inside the launch wedge, referential integrity for skill and expression keys, objective and check shapes, valid regexes, completion conditions consistent with objectives.
3. Pedagogical review by a second person against the §3.2 checklist. Required — a Scenario is teaching material, and a single author cannot self-review it.
4. Native-speaker review of all German strings.
5. Merge. A published version is **immutable**; any change ships as `v{n+1}`.
6. The seeder syncs `content/**` into `scenario_definitions`, `skill_definitions`, and `vocabulary_items`.

### 3.2 Review checklist

- Does the objective force speaking, or could the learner nod through it?
- Is the objective one concrete communicative task, not a topic?
- Do the checks actually detect the objective, without being satisfiable by parroting the tutor?
- Do the lexical matchers admit reasonable paraphrases, or will they produce false failures?
- Do at least 5 learner turns arise naturally, without the tutor interrogating?
- Are the three difficulty modes genuinely different in unpredictability, not merely in vocabulary rarity (`docs/04-scenario-system.md` §8)?
- Is the persona realistic for Germany, and free of stereotype?
- Does it avoid requiring obscure factual knowledge?
- Does it avoid inviting real personal data — especially in the doctor, Behörde, and Kita Scenarios (`docs/18` §3.1)?
- Is the German natural spoken register, not textbook prose?
- Does the current Scenario version link at least three topic words/collocations
  and three useful sentence patterns? Each item needs an English fallback gloss
  and a gloss for the launch learner language. The preparation screen presents
  words first and sentence patterns second; this self-check creates no mastery
  evidence and does not count toward the Scenario's spoken-turn minimum.

### 3.3 Seeder

`scripts/seed-content.mjs`, idempotent, safe to re-run:

- upsert `skill_definitions` by `key`, resolving `parentId` in a second pass;
- upsert `vocabulary_items` by `normalized_key`;
- insert `scenario_definitions` on `(scenario_key, version)`; if the row exists and its content hash differs, **fail loudly** — a published version was edited in place, which violates immutability;
- resolve `targetSkillKeys` and `targetExpressionKeys` to IDs; an unknown key aborts the whole run inside one transaction;
- set `is_active` from a per-environment allowlist, so a Scenario can be staged before production exposure;
- print a summary of inserted, unchanged, and skipped rows.

Run in CI against an ephemeral database on every PR touching `content/**`.

---

## 4. Evaluation harness mechanics

`docs/08-evaluation-and-analytics.md` names the rubrics. These are the mechanics.

### 4.1 Dataset layout

```text
eval/
  utterances/          single learner turns with expected labels
    de-b1-0001.json
  sessions/            full transcripts with expected analysis
    landlord-heater-0001.json
  profiles/            synthetic learners for multi-session simulation
    b1-weak-subordinate-order.json
  baselines/           recorded scores per prompt version
    session-analysis.p1.0.json
```

An utterance case:

```json
{
  "caseId": "de-b1-0001",
  "utteranceDe": "Ich warte für den Bus.",
  "context": { "scenarioKey": "housing.viewing_apartment", "estimatedCefr": "B1" },
  "expect": {
    "shouldCorrect": true,
    "category": "preposition.verb_collocation",
    "correctedDeAcceptable": ["Ich warte auf den Bus."],
    "mustNotFlagCategories": ["word_order.main_clause_v2"]
  },
  "tags": ["chinese-l1-transfer", "preposition"]
}
```

Composition target for the first 100 cases: 25 correct German that must **not** be corrected, 30 common Chinese-L1 transfer errors, 15 ambiguous or context-dependent, 10 colloquial-but-valid, 10 ASR-noise-corrupted, 10 spanning A2 and B2 edges. Plus 20–30 full session transcripts.

### 4.2 Scorers

Deterministic where possible:

| Rubric | Scorer |
|---|---|
| False-correction rate | share of `shouldCorrect: false` cases where the model flagged an error — **the primary quality metric**, because a wrong correction poisons learner memory |
| Correction recall | share of `shouldCorrect: true` cases detected |
| Category accuracy | exact enum match on detected cases |
| Correction acceptability | detected correction matches an accepted variant after normalization; otherwise LLM-judge with a fixed rubric prompt, versioned like any other prompt |
| Feedback count discipline | ≤ 3 items, exactly 1 strength, exactly 1 retry task |
| Grounding | every quote traceable to a transcript turn |
| Privacy leakage | deny-pattern scan over all output fields; **any** hit fails the run |
| Schema validity | Zod validation pass rate |
| Tutor overtalk | tutor words ÷ learner words on simulated sessions |
| Role break | detector for meta-language ("as an AI", "let's practice", grammar terms mid-roleplay) |

### 4.3 CI gates

| Metric | Gate |
|---|---|
| Schema validity | 100 %, blocking |
| Privacy leakage | 0 hits, blocking |
| False-correction rate | ≤ 5 %, blocking |
| Category accuracy | ≥ 80 %, blocking |
| Correction recall | ≥ 70 %, warning below, blocking below 60 % |
| Feedback discipline | 100 %, blocking |
| Any metric vs. recorded baseline | no regression over 3 points without an explicit override note in the PR |

The full set runs on prompt or model changes and nightly. A fast subset (20 cases) runs on every PR.

### 4.4 Multi-session simulation

Synthetic profiles drive scripted learners through 10 sessions with a fake voice provider. Assertions: error patterns promote and later resolve, review items appear and space out, recommendations shift toward weak skills, hint dependency falls for a "learning" profile, and no learner-state field grows unboundedly. This is where the `docs/13-learning-rules.md` constants get tuned.

### 4.5 Labeling

Cases are labeled by a German-proficient reviewer, ideally one who understands Chinese-L1 error patterns. Every case records `labeledBy` and `labeledAt`. Disagreements are resolved by a second reviewer and the case is tagged `contested` — contested cases are excluded from blocking gates but still reported.

---

## 5. Analytics event schemas

The event names in `docs/06-data-model.md` §5 need property contracts, or the data is unanalyzable later.

### 5.1 Common envelope

Every event: `eventName`, `eventId` (client UUID, for dedupe), `occurredAt` (RFC 3339 UTC), `analyticsId` (pseudonymous, resettable), `sessionAppId`, `appVersion`, `platform`, `locale`, `learningRulesVersion` where relevant. Never: email, auth user ID, transcript text, audio URLs.

### 5.2 Key events

| Event | Properties |
|---|---|
| `onboarding_completed` | `selfReportedCefr`, `goalKey`, `correctionMode`, `windowKind`, `notificationsConsented`, `elapsedSeconds` |
| `baseline_speaking_completed` | `speechSeconds`, `estimatedCefr`, `bandConfidence`, `evidenceSufficient` |
| `daily_mission_created` | `missionType`, `targetKey`, `estimatedMinutes`, `selectionRule` (the §9 policy branch of doc 15) |
| `daily_mission_started` | `missionType`, `entryPoint` (`notification` / `today_screen` / `deep_link`) |
| `scenario_started` | `scenarioKey`, `scenarioVersion`, `difficultyMode`, `voiceMode` (`realtime` / `push_to_talk`) |
| `learner_spoken_turn` | `turnIndex`, `class` (doc 15 §2.2), `speechMs`, `asrConfidenceBucket` |
| `hint_used` | `level`, `turnIndex`, `targetSkillKey` |
| `scenario_completed` | `meaningfulTurns`, `learnerSpeakingSeconds`, `tutorSpeakingSeconds`, `taskSuccess`, `objectivesMetCount`, `durationSeconds` |
| `scenario_abandoned` | `state`, `meaningfulTurns`, `abandonReason` |
| `feedback_viewed` | `itemCount`, `topCategory` |
| `feedback_rated` | `rating`, `category`, `rank`, `confidenceBucket` |
| `retry_completed` | `outcome`, `hintLevelUsed`, `targetSkillKey` |
| `review_item_completed` | `reviewType`, `outcome`, `intervalIndexBefore`, `intervalIndexAfter` |
| `notification_sent` | `missionType`, `localDate`, `windowKind` |
| `notification_opened` | `missionType`, `secondsSinceSent` |
| `entitlement_blocked` | `tier`, `reason`, `remainingSeconds` |
| `voice_error` | `stage`, `errorCode`, `recovered` |
| `analysis_failed` | `reason`, `promptVersion` |

Definitions live in one typed registry in `packages/contracts`; emitting an unregistered event or an unknown property fails typecheck. No analytics call fires before consent (`docs/18` §9).

### 5.3 Vendor

EU-hosted PostHog or a self-hosted equivalent in the same EU project. Decision criteria: EU residency, event-schema enforcement, retention control, and an export path. Product analytics stays separate from the learning evidence store — learning metrics are computed from Postgres, never from the analytics vendor, because learning data must be authoritative and auditable.

---

## 6. Localization

- **Learner language** is one BCP 47 `learnerLanguage` value per learner. It defaults to `zh-CN`; `en-US`, `fr-FR`, or another valid tag is an alternative selection, not an additional simultaneous language. It controls coaching explanations and may also select UI copy when that catalog is installed.
- **Target language** is fixed to German in Phase 1. Scenario objectives, German examples, tutor speech, correction forms, and speech recognition remain German regardless of `learnerLanguage`.
- **Localization is optional per deployment.** JSON localization maps (`localized_names`, `localized_glosses`, `localized_titles`) may contain only the catalogs a deployment ships. Supporting a learner language for AI explanations does not require every Scenario to contain a translation in that language. Missing authored labels fall back to German. Do not add `*_fr`, `*_it`, or similar columns.
- **String catalogs** as flat JSON per locale in `apps/mobile/src/i18n/{locale}.json`. Keys are semantic (`today.mission.cta.start`), never English sentences.
- **Never translate**: Scenario German content, target expressions, tutor speech, corrected forms. Feedback explanations are localized; German examples stay German. This mixed-language rendering must be styled so the two are visually distinguishable.
- **Notification copy** is localized and rendered server-side at send time from a template ID plus parameters, not composed on the client — the server owns the copy so it can be changed without an app release.
- **Formatting**: ICU message format for plurals and interpolation; durations and dates formatted per locale; local dates always as `YYYY-MM-DD` plus IANA timezone in transport (`docs/19-implementation-plan.md` §5).
- **CI check**: every key present in the base locale exists in all shipped locales; unused keys are reported.
- Pseudo-localization pass before release to catch layout overflow in Chinese and German strings.

---

## 7. Runbooks required before M3

Each is a short document with symptom, diagnosis, action, and escalation:

1. Realtime provider outage → degrade to push-to-talk.
2. Analysis backlog growth → queue depth, retry storms, poison tasks.
3. Audio deletion failures → `deletion_failed` sweep and manual reconciliation.
4. Notification duplicate or missing sends → `notification_sends` inspection.
5. Aggregate provider-cost discrepancy or abnormal session issuance → operations triage (`docs/15` §4.5).
6. Spend ceiling breach → automatic degradation verification.
7. Database pool exhaustion → Cloud Run max-instances vs. pooler limits.
8. Data-subject request handling → export, deletion, restriction.
9. Personal-data breach → 72-hour notification path.
10. Bad prompt or model rollout → revert to the previous pinned version.
