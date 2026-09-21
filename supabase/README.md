# Supabase project

This directory is the database and local Supabase infrastructure authority. It contains CLI configuration, ordered PostgreSQL migrations, seed data, and pgTAP security/schema tests. The hosted Supabase project supplies PostgreSQL and authentication; the server API runs separately on Google Cloud Run.

## Contents

| Path | Purpose |
| --- | --- |
| `config.toml` | Local Supabase service configuration. |
| `migrations/` | Ordered, append-only schema, constraints, RLS, roles, grants, jobs, and retention changes. |
| `manual/` | Explicitly invoked administrative SQL. Supabase CLI migration commands do not execute these files. |
| `seed.sql` | Repeatable local reference/development seed data. |
| `tests/` | pgTAP schema, RLS, and privileged-role verification. |

`.temp/` and `.branches/` are Supabase CLI working state, not authored architecture.

The local API listens on `http://127.0.0.1:54331`; PostgreSQL remains on
`54322`. Port `54321` conflicts with an existing PostgreSQL listener on the
Windows development host. That conflict resets HTTP requests and causes the
CLI's REST readiness check to time out even when PostgREST is healthy inside
Docker. Keep local clients aligned with `[api].port` in `config.toml`.
`npm run test:storage` reads local credentials from `supabase status`; it does
not use cloud credentials. A normal `supabase start` must pass health checks.

## Database table guide

The seven files in [migrations/](migrations/) define 33 application tables in
the `public` schema. This guide describes the resulting schema after migration
`007`, including later column renames and removals. Supabase itself manages
`auth.users`, `storage.buckets`, and `storage.objects`; these migrations reference
those tables and configure the private `learner-audio` bucket, but do not create
the Supabase system tables.

In the tables below, **FK** means a database-enforced foreign key. Unless noted
otherwise, learner-owned rows have a `user_id` FK to `auth.users`. Relationships
through that identity do not imply a foreign key to `learner_profiles`.

### Learner identity and reusable content

| Table | Function | Keys and relationships |
| --- | --- | --- |
| `learner_profiles` | Learner language, level estimates, correction preferences, notification settings, consent, and audio-retention preferences. | `user_id` is both the primary key and FK to `auth.users`: at most one profile per account. |
| `learning_goals` | Prioritized learner goals and their active, paused, achieved, or dropped state. | Many goals per user; `(user_id, goal_key)` is unique. |
| `skill_definitions` | Shared catalog of skills, categories, CEFR ranges, and localized names. | Unique `key`; optional `parent_id` FK to the same table forms a skill hierarchy. |
| `vocabulary_items` | Shared catalog of words, chunks, and expressions, with normalized identifiers, domains, and localized glosses. | Unique `key` and `normalized_key`; referenced by learner vocabulary state and evidence. |
| `scenario_definitions` | Versioned, curated Scenario skeleton: roles, objectives, success checks, target skills/vocabulary, and localized titles. | `(scenario_key, version)` is unique. Skill and vocabulary ID arrays are logical catalog references, not FKs. One definition can serve many sessions. |

Catalog localization uses `localized_names`, `localized_glosses`, and
`localized_titles` JSON objects. The learner's support language is
`learner_profiles.learner_language`. The old Chinese-specific columns and
`native_languages` array no longer exist after migrations `006` and `007`.

### Speaking sessions and source records

| Table | Function | Keys and relationships |
| --- | --- | --- |
| `scenario_sessions` | One learner's attempt at a Scenario, including state, difficulty, personalized targets, speaking counters, and outcome. | FK to `scenario_definitions`; retains an immutable `scenario_version`. A partial unique index permits only one session in `roleplay_active` or `retry_active` per user. |
| `scenario_objective_checks` | Per-session objective checks, satisfaction results, and their source. | FK to the session and optional source `messages` row; `(scenario_session_id, check_key)` is unique. |
| `conversations` | Groups dialogue for roleplay, baseline, retry, or review. | Optional FK to a session; one session may have multiple conversations. |
| `messages` | Ordered dialogue records, including transcripts, modality, utterance classification, timing, and source trust. | FK to `conversations`; `(conversation_id, sequence_no)` is unique. A message reaches its session through its conversation. |
| `hint_events` | Records assistance used during a session so learning evidence can account for hint dependence. | FK to the session and optional FK to `skill_definitions`. |
| `audio_assets` | Metadata and retention/deletion lifecycle for stored learner or tutor audio. Audio bytes live in Storage. | FK to the session and optional FK to `messages`; `(bucket, object_key)` identifies the object, without an FK to `storage.objects`. |

### Analysis, evidence, and learner memory

| Table | Function | Keys and relationships |
| --- | --- | --- |
| `session_analyses` | Versioned session assessment, model/prompt provenance, application timestamp, strength, retry task, and satisfied semantic checks. | FK to the session; `(scenario_session_id, analysis_version)` is unique. |
| `error_occurrences` | A specific observed error with original/corrected text, confidence, and dispute status. An occurrence alone is not a persistent weakness. | FK to the session; optional FKs to the analysis, source message, and skill. |
| `error_patterns` | Aggregated hypotheses about recurring learner errors, with counts, priority, and candidate/active/improving/resolved status. | Optional skill FK; `(user_id, normalized_key)` is unique. Occurrences are associated logically by learner and normalized key, not by an occurrence-to-pattern FK. |
| `learning_evidence` | Traceable observations supporting skill or vocabulary updates, including confidence, hint use, weighting, and rules version. | FK to the session; optional FKs to analysis, source message, error occurrence, skill, and vocabulary item. At least a skill or vocabulary target is required. |
| `skill_states` | Current per-learner skill mastery, confidence, trend, evidence count, and next-review timing. | Composite primary key `(user_id, skill_id)`; skill FK to `skill_definitions`. Evidence feeds this aggregate through application logic. |
| `skill_state_snapshots` | Daily historical skill mastery and confidence for progress trends. | Primary key `(user_id, skill_id, snapshot_date)`; separate user and skill FKs, not a composite FK to `skill_states`. |
| `vocabulary_states` | Per-learner vocabulary acquisition stage, practice counters, hint dependence, and review timing. | Composite primary key `(user_id, vocabulary_item_id)` with FK to `vocabulary_items`. |
| `feedback_items` | Ranked learner-facing corrections and explanations, plus learner ratings. | FK to the session and optional FKs to analysis and error occurrence; rank is unique within a session/analysis and limited to 1–3. Current text fields are `title`, `explanation`, and `language_tag`. |
| `review_items` | Scheduled practice derived from errors, vocabulary, skills, or retry targets, with due dates and outcome history. | Optional skill, vocabulary, and origin-session FKs. `(source_type, source_id)` is a polymorphic logical reference, not an FK; uniqueness also includes user and rules version. |
| `daily_missions` | One selected next activity per learner's local date, with recommendation reason and completion state. | `(user_id, local_date)` is unique; optional session FK. `target_kind` with `target_id`/`target_key` identifies the recommended target logically. |
| `assessments` | Baseline or checkpoint level estimates, confidence, dimension bands, and evidence sufficiency. | User-owned; optional FK to the source session. |
| `learner_state_mutations` | Append-only audit of learner-state changes, including before/after values, cause, and versions. | Optional session and analysis FKs. `entity_table` and `entity_key` identify the changed entity logically rather than through an FK. |

### AI execution and background processing

| Table | Function | Keys and relationships |
| --- | --- | --- |
| `ai_executions` | Append-only provider execution metadata: model/prompt versions, status, latency, token/audio usage, and idempotency. | Optional user and session FKs; a session reference requires an owner. Referenced by quarantined outputs. |
| `ai_output_quarantine` | Invalid or rejected AI candidate payloads and rejection reasons, held until `purge_after`. These are separate from applied learning evidence. | Optional user, session, and AI-execution FKs. |
| `command_idempotency` | Request fingerprints and recorded API responses so repeated commands can be deduplicated. | `idempotency_key` is the primary key; user FK and expiry timestamp. No session FK. |
| `job_executions` | Durable background-job attempts and running, succeeded, retryable-failed, or poisoned status. Stores metadata only. | `(task_name, idempotency_key, attempt)` is unique. No FKs; task payloads, tokens, transcripts, and object keys are forbidden. |

### Entitlements, usage, notifications, and deletion

| Table | Function | Keys and relationships |
| --- | --- | --- |
| `entitlements` | Current subscription tier, source, limits, billing window, and reconciliation status. | `user_id` is the primary key and user FK: at most one entitlement record per account. |
| `usage_ledger` | Append-only speaking/audio usage settlements, reconciliations, and adjustments for metering. | User FK and optional session FK; `(scenario_session_id, source)` is unique for non-null sessions. Related to entitlements through the user, not a direct FK. |
| `usage_reconciliations` | Differences between provider-reported and ledger usage, including investigation/resolution state. | Optional user and session FKs; no FK to an individual ledger row. |
| `push_tokens` | Device push destinations, platform, last-seen time, and invalidation state. | Many tokens per user; the token itself is unique. |
| `notification_sends` | Planned/sent notifications, delivery failures, and opening timestamps. | User FK and optional daily-mission FK. A partial unique index permits one daily-mission notification per user/local date. No FK to `push_tokens`. |
| `deletion_audit` | Append-only deletion-request events, deleted-category counts, and processor confirmations. | `(request_id, event_kind)` is unique. `subject_user_id` deliberately has no FK so the audit can survive account deletion. |

### How the core tables connect

This diagram shows selected enforced relationships; it omits other FKs and the
logical references described above. `o{` means zero or more child rows, `o|`
means an optional parent, and `||` means exactly one parent.

```mermaid
erDiagram
    auth_users ||--o| learner_profiles : has
    auth_users ||--o{ scenario_sessions : owns
    scenario_definitions ||--o{ scenario_sessions : instantiated_as
    scenario_sessions o|--o{ conversations : groups
    conversations ||--o{ messages : contains
    scenario_sessions ||--o{ session_analyses : assessed_by
    scenario_sessions ||--o{ scenario_objective_checks : tracks
    session_analyses o|--o{ error_occurrences : identifies
    session_analyses o|--o{ learning_evidence : supports
    session_analyses o|--o{ feedback_items : produces
    skill_definitions o|--o{ learning_evidence : targets
    skill_definitions ||--o{ skill_states : summarized_for_learner
    vocabulary_items ||--o{ vocabulary_states : summarized_for_learner
    scenario_sessions o|--o{ review_items : originates
    daily_missions o|--o{ notification_sends : prompts
```

For a typical learning loop, the API creates a `scenario_sessions` row from a
curated definition, then records conversations, spoken messages, objective
checks, and hint use. An assessment is recorded in `session_analyses`; derived
errors, feedback, and evidence retain references to their sources. Application
logic aggregates that evidence into skill/vocabulary state and error patterns,
records changes in `learner_state_mutations`, and schedules review items and a
future daily mission. Those aggregation and scheduling steps are not automatic
foreign-key behavior.

### Ownership, retention, and migration evolution

User-owned parent/child relationships also use composite FKs such as
`(scenario_session_id, user_id)` to prevent one learner's child record from
referencing another learner's session. This complements row-level security,
including when privileged backend roles write data. Authenticated clients have
owner-scoped read policies for learner data; curated content is readable under
its catalog policies. Backend roles perform authorized writes.

Many account/session relationships use `ON DELETE CASCADE`. Optional provenance
references often use `ON DELETE SET NULL` so remaining records can outlive their
source. These actions differ by FK; consult the migration before implementing
deletion. The append-only triggers permit referential cleanup and explicitly
authorized retention deletion by `app_deletion`. Deleting an `audio_assets`
metadata row does not itself delete the Storage object; storage cleanup must
follow the asset lifecycle.

| Migration | Effect on this guide |
| --- | --- |
| [001](migrations/001_initial_schema.sql) | Creates 32 application tables, ownership constraints, indexes, RLS/grants, audit triggers, and the private audio bucket. |
| [002](migrations/002_step9_analysis_closure.sql) | Adds structured strength, retry-task, and semantic-check fields to session analyses. |
| [003](migrations/003_step11_jobs.sql) | Adds `job_executions`, bringing the total to 33 application tables. |
| [004](migrations/004_api_analysis_fallback_grants.sql) | Extends API-role grants for in-process analysis; creates no tables. |
| [005](migrations/005_language_neutral_localization.sql) | Introduces catalog localization maps and language-neutral feedback fields. |
| [006](migrations/006_single_learner_language.sql) | Replaces the transitional language fields with one `learner_language`. |
| [007](migrations/007_remove_chinese_specific_columns.sql) | Removes legacy Chinese-specific columns and updates feedback language tagging. |

## Change workflow

```text
create a new migration
  -> update adapter query types/repositories in the same change
  -> reset an empty local database
  -> apply all migrations and seed data
  -> run pgTAP and adapter integration tests
  -> review grants, RLS, ownership, retention, and rollback risk
  -> apply to staging before production
```

Never rewrite a migration already applied to a shared environment; add a new migration. Migrations are the schema authority—Kysely types and application code do not create tables.

`manual/purge_prelaunch_application_data.sql` is an intentionally destructive,
one-time pre-launch reset for the 40-Scenario catalog replacement. It is not a
migration and is never executed by `supabase db reset`, `supabase db push`, or
the test-database migration runner. Invoke it explicitly against the intended
database, apply it to staging first, verify that the application tables are
empty, and then run the content seeder so only the replacement catalog is
activated. It removes every application-owned row but preserves `auth.users`.

## Hosted signup confirmation email

`templates/confirmation.html` contains the branded confirmation email. Keep
`{{ .ConfirmationURL }}` in both links: Supabase generates the verification URL
and verifies the email before redirecting. `auth-email-settings.json` selects
`vmate://` as the hosted redirect, which opens the installed Android app. Users
then sign in with their email and password. Open the email on the phone with
vmate installed; a desktop without an app handler cannot open this destination.

Preview or apply the hosted settings from the repository root:

```powershell
node scripts/configure-auth-email.mjs
node scripts/configure-auth-email.mjs --apply
```

If Supabase rejects template customization on a free project using its default
email provider, configure custom SMTP or upgrade the project before applying
the template. The redirect can be applied independently:

```powershell
node scripts/configure-auth-email.mjs --apply --redirect-only
```

Applying requires a Supabase personal access token in `SUPABASE_ACCESS_TOKEN`
(the process environment or ignored `.env.cloud`). A service-role key cannot
manage Auth configuration. The script reads the project from `.env.cloud`,
updates only the confirmation subject/template and redirect settings, removes
loopback destinations from the hosted allow list, and reads back the result.
These files alone do not update the hosted project. Do not push the local
`config.toml` to apply this change: its local URLs and development confirmation
settings are intentionally different. Request a fresh confirmation email after
applying; previously issued emails retain their original links.

## Local commands

From the repository root, with Docker running:

```powershell
npm run db:start
npm run db:reset
npm run test:db
npm run db:stop
```

Backend services connect using least-privilege database identities stored in Secret Manager. Mobile clients use the Supabase anon key and owner-scoped read policies; privileged server writes go through the API. Do not commit database passwords, service-role keys, access tokens, dumps containing learner data, or generated connection files.
