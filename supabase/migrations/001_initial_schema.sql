-- AI Tutor Phase-1 baseline schema.
--
-- Scope: everything the first vertical slice needs, including the production
-- boundary items required by docs/19-implementation-plan.md Phase C:
-- auth.users foreign keys, RLS on every user-owned table, updated_at triggers,
-- append-only audit, idempotency constraints, audio lifecycle, AI execution
-- audit, and entitlement/usage metering.
--
-- Authorization model (ADR 006, decision backlog §0.3): the Node service verifies
-- Supabase JWTs and performs application-level authorization. RLS below is
-- defense in depth for direct client access via the `authenticated` role. The
-- backend connects with a role that bypasses RLS and is therefore responsible
-- for its own ownership predicates.
--
-- Learning constants referenced here (thresholds, weights, intervals) are
-- specified in docs/13-learning-rules.md and versioned as learning_rules_version.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enumerations
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_type where typname = 'cefr_level') then
    create type cefr_level as enum ('A1','A2','B1','B2','C1','C2','unknown');
  end if;
  if not exists (select 1 from pg_type where typname = 'correction_mode') then
    create type correction_mode as enum ('light','balanced','intensive');
  end if;
  if not exists (select 1 from pg_type where typname = 'input_modality') then
    create type input_modality as enum ('speech','text');
  end if;
  if not exists (select 1 from pg_type where typname = 'utterance_class') then
    create type utterance_class as enum ('noise','minimal','meaningful','substantive');
  end if;
  if not exists (select 1 from pg_type where typname = 'message_role') then
    create type message_role as enum ('learner','tutor','system');
  end if;
  if not exists (select 1 from pg_type where typname = 'skill_category') then
    create type skill_category as enum ('grammar','communication','vocabulary','pronunciation','domain','fluency');
  end if;
  if not exists (select 1 from pg_type where typname = 'mastery_trend') then
    create type mastery_trend as enum ('improving','stable','declining','unknown');
  end if;
  if not exists (select 1 from pg_type where typname = 'vocabulary_stage') then
    create type vocabulary_stage as enum ('unknown','recognized','understood','recalled','produced','reliable');
  end if;
  if not exists (select 1 from pg_type where typname = 'scenario_session_state') then
    create type scenario_session_state as enum (
      'created','briefed','roleplay_active','roleplay_complete','analysis_pending',
      'feedback_ready','retry_active','completed','abandoned','failed_technical','analysis_failed'
    );
  end if;
  if not exists (select 1 from pg_type where typname = 'task_success') then
    create type task_success as enum ('full','partial','not_achieved','unknown');
  end if;
  if not exists (select 1 from pg_type where typname = 'error_pattern_status') then
    create type error_pattern_status as enum ('candidate','active','improving','resolved');
  end if;
  if not exists (select 1 from pg_type where typname = 'priority_level') then
    create type priority_level as enum ('low','medium','high');
  end if;
  if not exists (select 1 from pg_type where typname = 'learning_evidence_kind') then
    create type learning_evidence_kind as enum (
      'spoken_unassisted_success','spoken_hinted_success','spoken_error',
      'self_correction','recognition_success','task_success'
    );
  end if;
  if not exists (select 1 from pg_type where typname = 'feedback_rating') then
    create type feedback_rating as enum ('helpful','not_helpful','not_an_error');
  end if;
  if not exists (select 1 from pg_type where typname = 'communication_impact') then
    create type communication_impact as enum ('blocked','hindered','cosmetic');
  end if;
  if not exists (select 1 from pg_type where typname = 'review_item_status') then
    create type review_item_status as enum ('due','scheduled','completed','retired');
  end if;
  if not exists (select 1 from pg_type where typname = 'review_type') then
    create type review_type as enum (
      'correction_rebuild','grammar_form','recall_from_intent',
      'spoken_production','mini_roleplay','listen_and_respond'
    );
  end if;
  if not exists (select 1 from pg_type where typname = 'daily_mission_type') then
    create type daily_mission_type as enum ('scenario','review','micro_speaking','resume');
  end if;
  if not exists (select 1 from pg_type where typname = 'daily_mission_status') then
    create type daily_mission_status as enum ('planned','opened','started','completed','dismissed');
  end if;
  if not exists (select 1 from pg_type where typname = 'audio_lifecycle_state') then
    create type audio_lifecycle_state as enum ('active','deletion_pending','deleted','deletion_failed');
  end if;
  if not exists (select 1 from pg_type where typname = 'entitlement_tier') then
    create type entitlement_tier as enum ('free','pro','comp');
  end if;
  if not exists (select 1 from pg_type where typname = 'ai_execution_status') then
    create type ai_execution_status as enum ('succeeded','invalid_output','provider_error','timeout','quarantined');
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Shared triggers
-- ---------------------------------------------------------------------------

create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end
$$;

-- Guards append-only tables against silent history rewriting.
create or replace function forbid_update_delete() returns trigger
language plpgsql as $$
begin
  -- Referential actions execute in a nested trigger. Permit those so account
  -- deletion can cascade/anonymize without turning an audit table into an
  -- undeletable blocker. Direct UPDATE/DELETE reaches depth 1 and is rejected.
  if pg_trigger_depth() > 1 then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  -- Retention is still deletion, not mutation: the dedicated deletion worker
  -- may purge rows after their documented retention period when it has an
  -- explicit DELETE grant. It never receives UPDATE on append-only tables.
  if tg_op = 'DELETE' and current_user = 'app_deletion' then
    return old;
  end if;
  raise exception 'table %.% is append-only', tg_table_schema, tg_table_name;
end
$$;

-- Protects immutable snapshot columns while allowing the rest of a row to
-- follow its explicit state machine.
create or replace function forbid_column_update() returns trigger
language plpgsql as $$
declare
  column_name text := tg_argv[0];
begin
  if to_jsonb(old) -> column_name is distinct from to_jsonb(new) -> column_name then
    raise exception 'column %.%.% is immutable', tg_table_schema, tg_table_name, column_name;
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- Learner profile and goals
-- ---------------------------------------------------------------------------

create table learner_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  explanation_language text not null default 'zh-CN',
  self_reported_cefr cefr_level not null default 'unknown',
  estimated_cefr cefr_level not null default 'unknown',
  estimated_cefr_confidence double precision not null default 0
    check (estimated_cefr_confidence between 0 and 1),
  correction_mode correction_mode not null default 'balanced',
  preferred_session_minutes int not null default 8
    check (preferred_session_minutes between 2 and 60),
  timezone text not null default 'Europe/Berlin',
  window_kind text not null default 'none'
    check (window_kind in ('morning','lunch','evening','custom','none')),
  custom_local_time time,
  quiet_hours_start time not null default '22:00',
  quiet_hours_end time not null default '08:00',
  daily_notifications_enabled boolean not null default false,
  notification_consent_at timestamptz,
  consecutive_notification_ignores int not null default 0,
  analytics_consent boolean not null default false,
  -- Raw audio retention in hours. Default 24 implements "delete next calendar
  -- day" (FR-15); 0 means delete immediately after analysis. Values above 24
  -- require explicit consent (docs/16 §3).
  audio_retention_hours int not null default 24
    check (audio_retention_hours in (0, 24, 168, 720)),
  audio_retention_consent_at timestamptz,
  age_confirmed_adult boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint custom_window_needs_time
    check (window_kind <> 'custom' or custom_local_time is not null),
  constraint long_retention_needs_consent
    check (audio_retention_hours <= 24 or audio_retention_consent_at is not null)
);

create trigger trg_learner_profiles_updated_at
  before update on learner_profiles
  for each row execute function set_updated_at();

create table learning_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  goal_key text not null,
  domain text,
  priority int not null default 50 check (priority between 0 and 100),
  status text not null default 'active' check (status in ('active','paused','achieved','dropped')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, goal_key)
);

create trigger trg_learning_goals_updated_at
  before update on learning_goals
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- Curated content (seeded from content/**, never hand-edited in production)
-- ---------------------------------------------------------------------------

create table skill_definitions (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  parent_id uuid references skill_definitions(id),
  category skill_category not null,
  name_de text not null,
  name_zh text not null,
  cefr_min cefr_level,
  cefr_max cefr_level,
  description text,
  cross_scenario_utility double precision not null default 0.5
    check (cross_scenario_utility between 0 and 1),
  created_at timestamptz not null default now(),
  constraint parent_is_not_self check (parent_id is null or parent_id <> id)
);

create table vocabulary_items (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  lemma text not null,
  normalized_key text not null unique,
  item_type text not null default 'expression'
    check (item_type in ('word','expression','collocation','sentence_frame','discourse_marker')),
  cefr_level cefr_level,
  gloss_zh text,
  domains jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table scenario_definitions (
  id uuid primary key default gen_random_uuid(),
  scenario_key text not null,
  version int not null check (version >= 1),
  schema_version int not null default 1,
  content_hash text not null,
  title_de text not null,
  title_zh text not null,
  domain text not null,
  cefr_min cefr_level not null,
  cefr_max cefr_level not null,
  estimated_minutes int not null check (estimated_minutes between 2 and 60),
  learner_role text not null,
  tutor_role text not null,
  setting text not null,
  objectives jsonb not null,
  success_criteria jsonb not null,
  min_meaningful_spoken_turns int not null check (min_meaningful_spoken_turns >= 3),
  max_duration_seconds int not null check (max_duration_seconds between 120 and 1800),
  required_objective_keys jsonb not null default '[]'::jsonb,
  target_skill_ids uuid[] not null default '{}',
  target_vocabulary_item_ids uuid[] not null default '{}',
  feedback_focus_skill_ids uuid[] not null default '{}',
  allowed_hints jsonb not null default '{}'::jsonb,
  difficulty_controls jsonb not null default '{}'::jsonb,
  opening_de text not null,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  unique (scenario_key, version),
  constraint cefr_range_ordered check (cefr_min <= cefr_max)
);

-- ---------------------------------------------------------------------------
-- Learner state
-- ---------------------------------------------------------------------------

create table skill_states (
  user_id uuid not null references auth.users(id) on delete cascade,
  skill_id uuid not null references skill_definitions(id),
  mastery double precision not null default 0.45 check (mastery between 0.02 and 0.98),
  estimate_confidence double precision not null default 0.2
    check (estimate_confidence between 0 and 0.95),
  evidence_count int not null default 0 check (evidence_count >= 0),
  trend mastery_trend not null default 'unknown',
  last_practiced_at timestamptz,
  last_unassisted_spoken_success_at timestamptz,
  next_review_at timestamptz,
  learning_rules_version int not null default 1,
  updated_at timestamptz not null default now(),
  primary key (user_id, skill_id)
);

create trigger trg_skill_states_updated_at
  before update on skill_states
  for each row execute function set_updated_at();

-- Daily snapshots so `trend` has a real 14-day comparison point
-- (docs/13-learning-rules.md §3.6) instead of an inferred one.
create table skill_state_snapshots (
  user_id uuid not null references auth.users(id) on delete cascade,
  skill_id uuid not null references skill_definitions(id),
  snapshot_date date not null,
  mastery double precision not null,
  estimate_confidence double precision not null,
  primary key (user_id, skill_id, snapshot_date)
);

create table vocabulary_states (
  user_id uuid not null references auth.users(id) on delete cascade,
  vocabulary_item_id uuid not null references vocabulary_items(id),
  stage vocabulary_stage not null default 'unknown',
  seen_count int not null default 0,
  recall_success_count int not null default 0,
  spoken_success_count int not null default 0,
  spoken_failure_count int not null default 0,
  consecutive_spoken_failures int not null default 0,
  current_hint_dependency_level int check (current_hint_dependency_level between 0 and 3),
  last_seen_at timestamptz,
  last_produced_at timestamptz,
  next_review_at timestamptz,
  learning_rules_version int not null default 1,
  updated_at timestamptz not null default now(),
  primary key (user_id, vocabulary_item_id)
);

create trigger trg_vocabulary_states_updated_at
  before update on vocabulary_states
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- Sessions and conversation
-- ---------------------------------------------------------------------------

create table scenario_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scenario_definition_id uuid not null references scenario_definitions(id),
  scenario_version int not null,
  state scenario_session_state not null default 'created',
  difficulty_mode text not null default 'standard'
    check (difficulty_mode in ('easy','standard','hard')),
  personalization jsonb not null default '{}'::jsonb,
  personalized_target_skill_ids uuid[] not null default '{}',
  woven_review_item_ids uuid[] not null default '{}',
  meaningful_spoken_turns int not null default 0 check (meaningful_spoken_turns >= 0),
  learner_speaking_seconds int not null default 0 check (learner_speaking_seconds >= 0),
  tutor_speaking_seconds int not null default 0 check (tutor_speaking_seconds >= 0),
  client_session_target_seconds int,
  task_success task_success not null default 'unknown',
  objectives_met_count int not null default 0,
  voice_mode text not null default 'realtime'
    check (voice_mode in ('realtime','push_to_talk')),
  usage_report_state text not null default 'ok'
    check (usage_report_state in ('ok','suspect_unreported','reconciled')),
  completion_reason text,
  learning_rules_version int not null default 1,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint completed_requires_timestamp
    check (state <> 'completed' or completed_at is not null)
);

-- Composite parent keys are referenced by every denormalized user-owned child.
-- This makes an ownership mismatch impossible even for a bypass-RLS backend.
alter table scenario_sessions add constraint scenario_sessions_id_user_unique
  unique (id, user_id);

create trigger trg_scenario_sessions_updated_at
  before update on scenario_sessions
  for each row execute function set_updated_at();

create trigger trg_scenario_sessions_version_immutable
  before update on scenario_sessions
  for each row execute function forbid_column_update('scenario_version');

-- Enforces "one active speaking session per user" from docs/15 §4.1 in the
-- database, because credential issuance is the only chokepoint the server has.
create unique index uniq_active_roleplay_per_user
  on scenario_sessions(user_id)
  where state in ('roleplay_active','retry_active');

-- Per-objective completion checks, satisfied deterministically during roleplay
-- and optionally by post-session analysis (docs/13-learning-rules.md §6).
create table scenario_objective_checks (
  id uuid primary key default gen_random_uuid(),
  scenario_session_id uuid not null references scenario_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  objective_key text not null,
  check_key text not null,
  matcher_kind text not null
    check (matcher_kind in ('lexical_any','lexical_all','lexical_regex','semantic')),
  required boolean not null default true,
  satisfied boolean not null default false,
  satisfied_by text check (satisfied_by in ('deterministic','analysis')),
  source_message_id uuid,
  satisfied_at timestamptz,
  unique (scenario_session_id, check_key)
);

create table conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scenario_session_id uuid references scenario_sessions(id) on delete cascade,
  kind text not null default 'roleplay'
    check (kind in ('roleplay','baseline','retry','review')),
  created_at timestamptz not null default now()
);

create table messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  -- Denormalized for RLS and per-user retention sweeps without a join.
  user_id uuid not null references auth.users(id) on delete cascade,
  role message_role not null,
  modality input_modality not null default 'speech',
  utterance_class utterance_class,
  transcript text,
  content_token_count int,
  speech_ms int check (speech_ms >= 0),
  asr_confidence double precision check (asr_confidence between 0 and 1),
  source_trust text not null default 'client_relayed'
    check (source_trust in ('client_relayed','provider_attested','server_observed')),
  sequence_no int not null,
  is_retry_attempt boolean not null default false,
  created_at timestamptz not null default now(),
  unique (conversation_id, sequence_no),
  constraint learner_speech_has_class
    check (role <> 'learner' or modality <> 'speech' or utterance_class is not null)
);

create table hint_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scenario_session_id uuid not null references scenario_sessions(id) on delete cascade,
  level int not null check (level between 1 and 3),
  turn_index int not null,
  target_skill_id uuid references skill_definitions(id),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Evidence, errors, feedback
-- ---------------------------------------------------------------------------

create table session_analyses (
  id uuid primary key default gen_random_uuid(),
  scenario_session_id uuid not null references scenario_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  -- "{promptVersion}:{outputSchemaVersion}:{learningRulesVersion}" (docs/14 §6).
  analysis_version text not null,
  prompt_key text not null,
  prompt_version text not null,
  model_id text not null,
  output_schema_version int not null,
  learning_rules_version int not null,
  task_success task_success not null,
  comprehensibility text,
  audio_quality_observed text,
  overall_confidence double precision check (overall_confidence between 0 and 1),
  applied_at timestamptz not null default now(),
  -- The idempotency guarantee: replaying a Cloud Task cannot double-apply.
  unique (scenario_session_id, analysis_version)
);

create table error_occurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scenario_session_id uuid not null references scenario_sessions(id) on delete cascade,
  session_analysis_id uuid references session_analyses(id) on delete cascade,
  source_message_id uuid references messages(id) on delete set null,
  skill_id uuid references skill_definitions(id),
  category text not null,
  normalized_key text not null,
  original_text text not null,
  corrected_text text not null,
  confidence double precision not null check (confidence between 0 and 1),
  blocked_communication boolean not null default false,
  localization_confidence double precision check (localization_confidence between 0 and 1),
  disputed boolean not null default false,
  learning_rules_version int not null default 1,
  created_at timestamptz not null default now()
);

create table error_patterns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  normalized_key text not null,
  category text not null,
  skill_id uuid references skill_definitions(id),
  status error_pattern_status not null default 'candidate',
  occurrence_count int not null default 0 check (occurrence_count >= 0),
  distinct_session_count int not null default 0,
  disputed_count int not null default 0,
  recent_success_count int not null default 0,
  mean_confidence double precision,
  priority priority_level not null default 'medium',
  example_corrected_text text,
  first_occurred_at timestamptz not null default now(),
  last_occurred_at timestamptz not null default now(),
  last_success_at timestamptz,
  suppressed boolean not null default false,
  learning_rules_version int not null default 1,
  updated_at timestamptz not null default now(),
  unique (user_id, normalized_key),
  -- Encodes docs/13 §5.2: `active` needs two independent sessions.
  constraint active_needs_two_sessions
    check (status <> 'active' or distinct_session_count >= 2)
);

create trigger trg_error_patterns_updated_at
  before update on error_patterns
  for each row execute function set_updated_at();

create table learning_evidence (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scenario_session_id uuid not null references scenario_sessions(id) on delete cascade,
  session_analysis_id uuid references session_analyses(id) on delete cascade,
  source_message_id uuid references messages(id) on delete set null,
  error_occurrence_id uuid references error_occurrences(id) on delete cascade,
  skill_id uuid references skill_definitions(id),
  vocabulary_item_id uuid references vocabulary_items(id),
  kind learning_evidence_kind not null,
  hint_level int check (hint_level between 0 and 3),
  raw_weight double precision not null,
  effective_weight double precision not null,
  modality input_modality not null default 'speech',
  confidence double precision not null check (confidence between 0 and 1),
  disputed boolean not null default false,
  learning_rules_version int not null,
  prompt_version text,
  model_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint evidence_targets_something
    check (skill_id is not null or vocabulary_item_id is not null)
);

create table feedback_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scenario_session_id uuid not null references scenario_sessions(id) on delete cascade,
  session_analysis_id uuid references session_analyses(id) on delete cascade,
  error_occurrence_id uuid references error_occurrences(id) on delete set null,
  rank int not null check (rank between 1 and 3),
  category text not null,
  title_zh text not null,
  explanation_zh text,
  original_text text,
  corrected_text text,
  natural_alternative text,
  communication_impact communication_impact not null default 'hindered',
  confidence double precision check (confidence between 0 and 1),
  user_rating feedback_rating,
  rated_at timestamptz,
  created_at timestamptz not null default now(),
  unique (scenario_session_id, session_analysis_id, rank)
);

create table review_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_type text not null
    check (source_type in ('error_pattern','vocabulary_item','skill','retry_target')),
  source_id uuid,
  review_type review_type not null,
  skill_id uuid references skill_definitions(id),
  vocabulary_item_id uuid references vocabulary_items(id),
  payload jsonb not null,
  interval_index int not null default 0 check (interval_index between 0 and 5),
  due_at timestamptz not null,
  status review_item_status not null default 'due',
  consecutive_unassisted_successes int not null default 0,
  attempt_count int not null default 0,
  last_result jsonb,
  origin_scenario_session_id uuid references scenario_sessions(id) on delete set null,
  learning_rules_version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Idempotent review creation (docs/13 §7.1).
  unique (user_id, source_type, source_id, learning_rules_version)
);

create trigger trg_review_items_updated_at
  before update on review_items
  for each row execute function set_updated_at();

create table daily_missions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  local_date date not null,
  mission_type daily_mission_type not null,
  target_kind text not null check (target_kind in ('scenario','review_set','skill','session')),
  target_id uuid,
  target_key text,
  reason_template_keys text[] not null default '{}',
  reason_params jsonb not null default '{}'::jsonb,
  selection_rule text not null,
  estimated_minutes int not null check (estimated_minutes between 2 and 30),
  status daily_mission_status not null default 'planned',
  notification_sent_at timestamptz,
  opened_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  scenario_session_id uuid references scenario_sessions(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Exactly one mission per learner local date (docs/12 §2).
  unique (user_id, local_date)
);

create trigger trg_daily_missions_updated_at
  before update on daily_missions
  for each row execute function set_updated_at();

create table assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  assessment_type text not null check (assessment_type in ('baseline','checkpoint')),
  estimated_cefr cefr_level not null default 'unknown',
  band_confidence double precision check (band_confidence between 0 and 1),
  dimension_bands jsonb not null default '{}'::jsonb,
  speech_seconds int not null default 0,
  evidence_sufficient boolean not null default false,
  provisional boolean not null default true,
  source_scenario_session_id uuid references scenario_sessions(id) on delete set null,
  prompt_version text,
  model_id text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Audio lifecycle (FR-15, docs/16 §7.1)
-- ---------------------------------------------------------------------------

create table audio_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scenario_session_id uuid references scenario_sessions(id) on delete cascade,
  message_id uuid references messages(id) on delete set null,
  bucket text not null,
  object_key text not null unique,
  source text not null check (source in ('learner_capture','tutor_render','derivative')),
  byte_size bigint,
  duration_ms int,
  retention_policy_snapshot jsonb not null,
  deletion_due_at timestamptz not null,
  lifecycle_state audio_lifecycle_state not null default 'active',
  deletion_attempts int not null default 0,
  last_deletion_attempt_at timestamptz,
  last_deletion_error text,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- AI execution audit and quarantine (append-only)
-- ---------------------------------------------------------------------------

create table ai_executions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  scenario_session_id uuid references scenario_sessions(id) on delete set null,
  prompt_key text not null,
  prompt_version text not null,
  model_id text not null,
  output_schema_name text,
  output_schema_version int,
  learning_rules_version int,
  status ai_execution_status not null,
  latency_ms int,
  input_tokens int,
  output_tokens int,
  audio_input_seconds int,
  audio_output_seconds int,
  provider_error_code text,
  idempotency_key text,
  created_at timestamptz not null default now(),
  unique (idempotency_key)
);

create trigger trg_ai_executions_append_only
  before update or delete on ai_executions
  for each row execute function forbid_update_delete();

create table ai_output_quarantine (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  scenario_session_id uuid references scenario_sessions(id) on delete cascade,
  ai_execution_id uuid references ai_executions(id) on delete set null,
  item_kind text not null,
  reason text not null
    check (reason in ('schema_invalid','unknown_reference','ungrounded','low_confidence',
                      'privacy_violation','policy_violation')),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  -- Reviewed for model quality, then deleted (docs/16 §4: 90 days).
  purge_after timestamptz not null default (now() + interval '90 days')
);

-- Every mutation of persistent learner state, for debugging and user trust
-- (docs/03-learner-memory.md §8).
create table learner_state_mutations (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_table text not null,
  entity_key text not null,
  operation text not null check (operation in ('insert','update','status_change','revert')),
  before_state jsonb,
  after_state jsonb,
  cause text not null
    check (cause in ('session_analysis','retry_result','review_result','dispute',
                     'decay_sweep','baseline_assessment','user_reset','admin_correction')),
  scenario_session_id uuid references scenario_sessions(id) on delete set null,
  session_analysis_id uuid references session_analyses(id) on delete set null,
  learning_rules_version int not null,
  prompt_version text,
  model_id text,
  created_at timestamptz not null default now()
);

create trigger trg_learner_state_mutations_append_only
  before update or delete on learner_state_mutations
  for each row execute function forbid_update_delete();

-- ---------------------------------------------------------------------------
-- Command idempotency (docs/19 Phase D step 4)
-- ---------------------------------------------------------------------------

create table command_idempotency (
  idempotency_key text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  request_fingerprint text not null,
  response_status int,
  response_body jsonb,
  state text not null default 'in_progress' check (state in ('in_progress','completed','failed')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  expires_at timestamptz not null default (now() + interval '24 hours')
);

-- ---------------------------------------------------------------------------
-- Entitlements and usage metering (docs/15 §4, §5)
-- ---------------------------------------------------------------------------

create table entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  tier entitlement_tier not null default 'free',
  source text not null default 'default'
    check (source in ('default','app_store','play_store','promo','admin')),
  store_transaction_id text,
  window_kind text not null default 'rolling_7d'
    check (window_kind in ('rolling_7d','billing_month')),
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz,
  speaking_seconds_soft_limit int,
  session_limit int not null default 3,
  status text not null default 'active'
    check (status in ('active','grace','expired','revoked')),
  reconciliation_flagged boolean not null default false,
  flagged_reason text,
  updated_at timestamptz not null default now(),
  unique (store_transaction_id)
);

create trigger trg_entitlements_updated_at
  before update on entitlements
  for each row execute function set_updated_at();

-- Append-only ledger. Remaining allowance is a query over this table, never a
-- mutable counter (docs/15 §5.2).
create table usage_ledger (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  scenario_session_id uuid references scenario_sessions(id) on delete set null,
  source text not null check (source in ('settlement','reconciliation','adjustment')),
  learner_speaking_seconds int not null default 0,
  tutor_speaking_seconds int not null default 0,
  billable_audio_seconds int not null default 0,
  client_session_target_seconds int,
  window_start timestamptz not null,
  window_end timestamptz not null,
  note text,
  created_at timestamptz not null default now(),
  unique (scenario_session_id, source)
);

create trigger trg_usage_ledger_append_only
  before update or delete on usage_ledger
  for each row execute function forbid_update_delete();

create table usage_reconciliations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  scenario_session_id uuid references scenario_sessions(id) on delete set null,
  provider_reported_seconds int not null,
  ledger_seconds int not null,
  divergence_ratio double precision not null,
  resolution text not null default 'open'
    check (resolution in ('open','accepted','adjusted','security_event','cleared')),
  reconciled_for_date date not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Notifications (docs/17 §2)
-- ---------------------------------------------------------------------------

create table push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique,
  platform text not null check (platform in ('ios','android')),
  last_seen_at timestamptz not null default now(),
  invalidated_at timestamptz,
  created_at timestamptz not null default now()
);

create table notification_sends (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  local_date date not null,
  kind text not null default 'daily_mission'
    check (kind in ('daily_mission','transactional')),
  daily_mission_id uuid references daily_missions(id) on delete set null,
  template_key text,
  template_params jsonb not null default '{}'::jsonb,
  scheduled_for timestamptz not null,
  sent_at timestamptz,
  delivery_status text not null default 'pending'
    check (delivery_status in ('pending','sent','failed','skipped')),
  failure_reason text,
  opened_at timestamptz,
  created_at timestamptz not null default now()
);

-- The duplicate guard: one proactive notification per learner per local date.
create unique index uniq_daily_notification_per_local_date
  on notification_sends(user_id, local_date)
  where kind = 'daily_mission';

-- ---------------------------------------------------------------------------
-- Deletion audit (retains counts, never content — docs/16 §7.3)
-- ---------------------------------------------------------------------------

create table deletion_audit (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  subject_user_id uuid not null,
  request_kind text not null
    check (request_kind in ('account_deletion','learning_history_reset','audio_purge','transcript_purge')),
  event_kind text not null
    check (event_kind in ('requested','in_progress','completed','failed')),
  recorded_at timestamptz not null default now(),
  category_counts jsonb not null default '{}'::jsonb,
  processor_confirmations jsonb not null default '{}'::jsonb,
  error_code text,
  unique (request_id, event_kind)
);

create trigger trg_deletion_audit_append_only
  before update or delete on deletion_audit
  for each row execute function forbid_update_delete();

-- ---------------------------------------------------------------------------
-- Ownership-consistent parent/child relationships
--
-- RLS is not a defense against the privileged API/background roles. These
-- composite keys ensure a child cannot name user B while referencing a parent
-- belonging to user A. Existing single-column foreign keys retain their
-- lifecycle behavior; these constraints add the ownership invariant.
-- ---------------------------------------------------------------------------

alter table conversations add constraint conversations_id_user_unique unique (id, user_id);
alter table messages add constraint messages_id_user_unique unique (id, user_id);
alter table session_analyses add constraint session_analyses_id_user_unique unique (id, user_id);
alter table error_occurrences add constraint error_occurrences_id_user_unique unique (id, user_id);
alter table ai_executions add constraint ai_executions_id_user_unique unique (id, user_id);
alter table daily_missions add constraint daily_missions_id_user_unique unique (id, user_id);

alter table scenario_objective_checks add constraint objective_checks_session_owner_fk
  foreign key (scenario_session_id, user_id) references scenario_sessions(id, user_id) on delete cascade;
alter table conversations add constraint conversations_session_owner_fk
  foreign key (scenario_session_id, user_id) references scenario_sessions(id, user_id) on delete cascade;
alter table messages add constraint messages_conversation_owner_fk
  foreign key (conversation_id, user_id) references conversations(id, user_id) on delete cascade;
alter table hint_events add constraint hint_events_session_owner_fk
  foreign key (scenario_session_id, user_id) references scenario_sessions(id, user_id) on delete cascade;
alter table session_analyses add constraint session_analyses_session_owner_fk
  foreign key (scenario_session_id, user_id) references scenario_sessions(id, user_id) on delete cascade;
alter table error_occurrences add constraint error_occurrences_session_owner_fk
  foreign key (scenario_session_id, user_id) references scenario_sessions(id, user_id) on delete cascade;
alter table error_occurrences add constraint error_occurrences_analysis_owner_fk
  foreign key (session_analysis_id, user_id) references session_analyses(id, user_id) on delete cascade;
alter table error_occurrences add constraint error_occurrences_message_owner_fk
  foreign key (source_message_id, user_id) references messages(id, user_id) on delete set null (source_message_id);
alter table scenario_objective_checks add constraint objective_checks_message_owner_fk
  foreign key (source_message_id, user_id) references messages(id, user_id) on delete set null (source_message_id);
alter table learning_evidence add constraint learning_evidence_session_owner_fk
  foreign key (scenario_session_id, user_id) references scenario_sessions(id, user_id) on delete cascade;
alter table learning_evidence add constraint learning_evidence_analysis_owner_fk
  foreign key (session_analysis_id, user_id) references session_analyses(id, user_id) on delete cascade;
alter table learning_evidence add constraint learning_evidence_message_owner_fk
  foreign key (source_message_id, user_id) references messages(id, user_id) on delete set null (source_message_id);
alter table learning_evidence add constraint learning_evidence_occurrence_owner_fk
  foreign key (error_occurrence_id, user_id) references error_occurrences(id, user_id) on delete cascade;
alter table feedback_items add constraint feedback_items_session_owner_fk
  foreign key (scenario_session_id, user_id) references scenario_sessions(id, user_id) on delete cascade;
alter table feedback_items add constraint feedback_items_analysis_owner_fk
  foreign key (session_analysis_id, user_id) references session_analyses(id, user_id) on delete cascade;
alter table feedback_items add constraint feedback_items_occurrence_owner_fk
  foreign key (error_occurrence_id, user_id) references error_occurrences(id, user_id) on delete set null (error_occurrence_id);
alter table review_items add constraint review_items_session_owner_fk
  foreign key (origin_scenario_session_id, user_id) references scenario_sessions(id, user_id) on delete set null (origin_scenario_session_id);
alter table daily_missions add constraint daily_missions_session_owner_fk
  foreign key (scenario_session_id, user_id) references scenario_sessions(id, user_id) on delete set null (scenario_session_id);
alter table assessments add constraint assessments_session_owner_fk
  foreign key (source_scenario_session_id, user_id) references scenario_sessions(id, user_id) on delete set null (source_scenario_session_id);
alter table audio_assets add constraint audio_assets_session_owner_fk
  foreign key (scenario_session_id, user_id) references scenario_sessions(id, user_id) on delete cascade;
alter table audio_assets add constraint audio_assets_message_owner_fk
  foreign key (message_id, user_id) references messages(id, user_id) on delete set null (message_id);
alter table ai_executions add constraint ai_executions_session_has_owner
  check (scenario_session_id is null or user_id is not null);
alter table ai_executions add constraint ai_executions_session_owner_fk
  foreign key (scenario_session_id, user_id) references scenario_sessions(id, user_id) on delete set null (scenario_session_id);
alter table ai_output_quarantine add constraint quarantine_session_has_owner
  check (scenario_session_id is null or user_id is not null);
alter table ai_output_quarantine add constraint quarantine_session_owner_fk
  foreign key (scenario_session_id, user_id) references scenario_sessions(id, user_id) on delete cascade;
alter table ai_output_quarantine add constraint quarantine_execution_owner_fk
  foreign key (ai_execution_id, user_id) references ai_executions(id, user_id) on delete set null (ai_execution_id);
alter table learner_state_mutations add constraint state_mutations_session_owner_fk
  foreign key (scenario_session_id, user_id) references scenario_sessions(id, user_id) on delete set null (scenario_session_id);
alter table learner_state_mutations add constraint state_mutations_analysis_owner_fk
  foreign key (session_analysis_id, user_id) references session_analyses(id, user_id) on delete set null (session_analysis_id);
alter table usage_ledger add constraint usage_ledger_session_owner_fk
  foreign key (scenario_session_id, user_id) references scenario_sessions(id, user_id) on delete set null (scenario_session_id);
alter table usage_reconciliations add constraint usage_reconciliations_session_owner_fk
  foreign key (scenario_session_id, user_id) references scenario_sessions(id, user_id) on delete set null (scenario_session_id);
alter table notification_sends add constraint notification_sends_mission_owner_fk
  foreign key (daily_mission_id, user_id) references daily_missions(id, user_id) on delete set null (daily_mission_id);

-- The bucket is private. Clients never receive an object policy; the Node API
-- uses a privileged Storage client to issue single-purpose signed URLs capped
-- at five minutes (docs/16 section 12).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'learner-audio',
  'learner-audio',
  false,
  10485760,
  array['audio/mpeg','audio/mp4','audio/ogg','audio/wav','audio/webm']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index idx_learning_goals_user on learning_goals(user_id) where status = 'active';
create index idx_skill_states_user_review on skill_states(user_id, next_review_at);
create index idx_vocabulary_states_user_review on vocabulary_states(user_id, next_review_at);
create index idx_scenario_sessions_user on scenario_sessions(user_id, created_at desc);
create index idx_scenario_sessions_state on scenario_sessions(state) where state in ('analysis_pending','roleplay_active');
create index idx_objective_checks_session on scenario_objective_checks(scenario_session_id);
create index idx_conversations_session on conversations(scenario_session_id);
create index idx_messages_conversation on messages(conversation_id, sequence_no);
create index idx_messages_user_created on messages(user_id, created_at desc);
create index idx_hint_events_session on hint_events(scenario_session_id);
create index idx_error_occurrences_user on error_occurrences(user_id, created_at desc);
create index idx_error_occurrences_key on error_occurrences(user_id, normalized_key) where disputed = false;
create index idx_error_patterns_user_status on error_patterns(user_id, status) where suppressed = false;
create index idx_learning_evidence_user on learning_evidence(user_id, created_at desc);
create index idx_learning_evidence_skill on learning_evidence(user_id, skill_id) where disputed = false;
create index idx_feedback_items_session on feedback_items(scenario_session_id, rank);
create index idx_review_items_user_due on review_items(user_id, due_at) where status in ('due','scheduled');
create index idx_daily_missions_user_date on daily_missions(user_id, local_date desc);
create index idx_assessments_user on assessments(user_id, created_at desc);
create index idx_audio_assets_due on audio_assets(deletion_due_at) where lifecycle_state in ('active','deletion_pending','deletion_failed');
create index idx_audio_assets_user on audio_assets(user_id, created_at desc);
create index idx_ai_executions_session on ai_executions(scenario_session_id, created_at desc);
create index idx_ai_executions_created on ai_executions(created_at desc);
create index idx_quarantine_purge on ai_output_quarantine(purge_after);
create index idx_state_mutations_user on learner_state_mutations(user_id, created_at desc);
create index idx_state_mutations_entity on learner_state_mutations(entity_table, entity_key);
create index idx_command_idempotency_expiry on command_idempotency(expires_at);
create index idx_usage_ledger_user_window on usage_ledger(user_id, window_start, window_end);
create index idx_usage_reconciliations_open on usage_reconciliations(reconciled_for_date) where resolution = 'open';
create index idx_push_tokens_user on push_tokens(user_id) where invalidated_at is null;
create index idx_notification_sends_schedule on notification_sends(scheduled_for) where delivery_status = 'pending';
create index idx_scenario_definitions_active on scenario_definitions(domain, cefr_min) where is_active = true;

-- ---------------------------------------------------------------------------
-- Row level security
--
-- Defense in depth (ADR 006). Curated content is world-readable to
-- authenticated users; every user-owned table is owner-read-only. Writes to
-- learner state go exclusively through the privileged backend role, which is why
-- no INSERT/UPDATE policies are granted to `authenticated` here.
-- ---------------------------------------------------------------------------

alter table skill_definitions enable row level security;
alter table vocabulary_items enable row level security;
alter table scenario_definitions enable row level security;

create policy skill_definitions_read on skill_definitions
  for select to authenticated using (true);
create policy vocabulary_items_read on vocabulary_items
  for select to authenticated using (true);
create policy scenario_definitions_read on scenario_definitions
  for select to authenticated using (is_active = true);

do $$
declare
  owned_table text;
  owned_tables text[] := array[
    'learner_profiles','learning_goals','skill_states','skill_state_snapshots',
    'vocabulary_states','scenario_sessions','scenario_objective_checks','conversations',
    'messages','hint_events','session_analyses','error_occurrences','error_patterns',
    'learning_evidence','feedback_items','review_items','daily_missions','assessments',
    'audio_assets','ai_output_quarantine','learner_state_mutations','command_idempotency',
    'entitlements','usage_ledger','usage_reconciliations','push_tokens','notification_sends'
  ];
begin
  foreach owned_table in array owned_tables loop
    execute format('alter table %I enable row level security', owned_table);
    execute format('alter table %I force row level security', owned_table);
    execute format(
      'create policy %I on %I for select to authenticated using (user_id = auth.uid())',
      owned_table || '_owner_read', owned_table
    );
  end loop;
end
$$;

-- ai_executions may have a null user_id for system calls; scope explicitly.
alter table ai_executions enable row level security;
create policy ai_executions_owner_read on ai_executions
  for select to authenticated using (user_id = auth.uid());

-- Feedback ratings are written only through the Node REST API. Do not grant an
-- authenticated UPDATE policy here: RLS limits rows, not columns, so such a
-- policy would also permit rewriting correction content and analysis linkage.

-- Deletion audit is operator-only: no policy is granted, so RLS denies all
-- access to `authenticated` while the table stays readable to the privileged backend role.
alter table deletion_audit enable row level security;
alter table deletion_audit force row level security;

alter table ai_executions force row level security;

-- The Data API receives only the capabilities explicitly declared here. RLS
-- then narrows authenticated SELECTs to the JWT owner. Anonymous users receive
-- no table privileges at all.
revoke all on all tables in schema public from anon, authenticated;
grant select on skill_definitions, vocabulary_items, scenario_definitions to authenticated;
grant select on
  learner_profiles, learning_goals, skill_states, skill_state_snapshots,
  vocabulary_states, scenario_sessions, scenario_objective_checks, conversations,
  messages, hint_events, session_analyses, error_occurrences, error_patterns,
  learning_evidence, feedback_items, review_items, daily_missions, assessments,
  audio_assets, ai_executions, ai_output_quarantine, learner_state_mutations,
  command_idempotency, entitlements, usage_ledger, usage_reconciliations,
  push_tokens, notification_sends
to authenticated;

-- Enforceable capability roles for server-side PostgreSQL connections. They
-- are deliberately NOLOGIN: staging/production provisioning creates separate
-- login identities and grants exactly one role. Both bypass client RLS, so
-- every query still requires an explicit user ownership predicate.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_api') then
    create role app_api nologin noinherit bypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'app_background') then
    create role app_background nologin noinherit bypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'app_deletion') then
    create role app_deletion nologin noinherit bypassrls;
  end if;
end
$$;

-- The migration/operator identity provisions runtime login roles and is also
-- used by local pgTAP to exercise the exact capability roles. NOINHERIT means
-- these grants confer nothing until an explicit SET ROLE.
grant app_api, app_background, app_deletion to postgres;

grant usage on schema public to app_api, app_background, app_deletion;
grant usage, select on all sequences in schema public to app_api, app_background, app_deletion;
grant execute on function set_updated_at() to app_api, app_background, app_deletion;
grant execute on function forbid_update_delete() to app_api, app_background, app_deletion;
grant execute on function forbid_column_update() to app_api, app_background, app_deletion;

grant select on skill_definitions, vocabulary_items, scenario_definitions to app_api, app_background;
grant select, insert, update, delete on
  learner_profiles, learning_goals, skill_states, vocabulary_states,
  scenario_sessions, scenario_objective_checks, conversations, messages,
  hint_events, feedback_items, review_items, daily_missions, assessments,
  audio_assets, command_idempotency, entitlements, push_tokens
to app_api;
grant select on
  skill_state_snapshots, session_analyses, error_occurrences, error_patterns,
  learning_evidence, ai_executions, ai_output_quarantine,
  learner_state_mutations, usage_ledger, usage_reconciliations,
  notification_sends, deletion_audit
to app_api;

grant select, insert, update on
  skill_states, skill_state_snapshots, vocabulary_states, scenario_sessions,
  scenario_objective_checks, session_analyses, error_occurrences, error_patterns,
  learning_evidence, feedback_items, review_items, daily_missions, assessments,
  audio_assets, ai_output_quarantine, command_idempotency, entitlements,
  usage_reconciliations, notification_sends, push_tokens
to app_background;
grant select, insert on
  ai_executions, learner_state_mutations, usage_ledger, deletion_audit
to app_background;
grant select on learner_profiles, conversations, messages to app_background;

-- Retention/deletion is isolated from both request handling and learning jobs.
-- This role can remove only expiring source/operational data and can append
-- lifecycle audit events. It cannot mutate learner state or feedback.
grant select on learner_profiles, scenario_sessions to app_deletion;
grant select, update, delete on audio_assets to app_deletion;
grant select, delete on
  messages, conversations, ai_output_quarantine, command_idempotency,
  ai_executions, usage_ledger
to app_deletion;
grant select, insert on deletion_audit to app_deletion;

-- ---------------------------------------------------------------------------
-- Notes for the implementer
--
-- 1. The privileged Kysely/backend role bypasses client RLS by design. Test
--    ownership predicates and least-privilege grants at the service boundary,
--    and separately test owner, non-owner, and anonymous direct-client paths.
-- 2. `error_occurrences.category` is validated against the closed enum in
--    docs/13-learning-rules.md §1 at the application boundary. It is text here
--    so a category addition does not require a type migration, but an unknown
--    value must be rejected before insert.
-- 3. Mastery is recomputable from `learning_evidence`; invariant 8 in
--    docs/13-learning-rules.md §11 must be tested against real rows.
-- 4. Nightly sweeps required: skill_state_snapshots write, confidence decay,
--    audio deletion, quarantine purge, command_idempotency expiry,
--    transcript retention (90 days), usage reconciliation.
-- ---------------------------------------------------------------------------
