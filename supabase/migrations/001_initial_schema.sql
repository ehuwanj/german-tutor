-- AI Tutor Phase-1 learning schema (baseline; review before production)
create extension if not exists pgcrypto;

create table if not exists learner_profiles (
  user_id uuid primary key,
  explanation_language text not null default 'zh-CN',
  self_reported_cefr text not null default 'unknown',
  estimated_cefr text not null default 'unknown',
  correction_mode text not null default 'balanced',
  preferred_session_minutes int not null default 8,
  timezone text,
  daily_window_start time,
  daily_window_end time,
  daily_notifications_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists learning_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  goal_key text not null,
  domain text,
  priority int not null default 50,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists skill_definitions (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  parent_id uuid references skill_definitions(id),
  category text not null,
  name_de text not null,
  name_zh text not null,
  cefr_min text,
  cefr_max text,
  description text,
  created_at timestamptz not null default now()
);

create table if not exists skill_states (
  user_id uuid not null,
  skill_id uuid not null references skill_definitions(id),
  mastery double precision not null default 0.5 check (mastery between 0 and 1),
  estimate_confidence double precision not null default 0 check (estimate_confidence between 0 and 1),
  evidence_count int not null default 0,
  trend text not null default 'unknown',
  last_practiced_at timestamptz,
  last_unassisted_spoken_success_at timestamptz,
  next_review_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, skill_id)
);

create table if not exists vocabulary_items (
  id uuid primary key default gen_random_uuid(),
  lemma text not null,
  normalized_key text not null unique,
  item_type text not null default 'expression',
  cefr_level text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists vocabulary_states (
  user_id uuid not null,
  vocabulary_item_id uuid not null references vocabulary_items(id),
  stage text not null default 'unknown',
  seen_count int not null default 0,
  recall_success_count int not null default 0,
  spoken_success_count int not null default 0,
  spoken_failure_count int not null default 0,
  highest_hint_needed int,
  last_seen_at timestamptz,
  last_produced_at timestamptz,
  next_review_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, vocabulary_item_id)
);

create table if not exists scenario_definitions (
  id uuid primary key default gen_random_uuid(),
  scenario_key text not null,
  version int not null,
  title_de text not null,
  title_zh text not null,
  domain text not null,
  cefr_min text not null,
  cefr_max text not null,
  estimated_minutes int not null,
  learner_role text not null,
  tutor_role text not null,
  setting text not null,
  objectives jsonb not null,
  success_criteria jsonb not null,
  min_meaningful_spoken_turns int not null default 4,
  target_skill_keys jsonb not null default '[]'::jsonb,
  target_vocabulary_keys jsonb not null default '[]'::jsonb,
  content jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (scenario_key, version)
);

create table if not exists scenario_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  scenario_definition_id uuid not null references scenario_definitions(id),
  scenario_version int not null,
  state text not null default 'created',
  personalization jsonb not null default '{}'::jsonb,
  meaningful_spoken_turns int not null default 0,
  learner_speaking_seconds int not null default 0,
  roleplay_outcome jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  scenario_session_id uuid references scenario_sessions(id),
  created_at timestamptz not null default now()
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  role text not null,
  modality text not null default 'speech',
  transcript text,
  audio_storage_key text,
  duration_ms int,
  sequence_no int not null,
  created_at timestamptz not null default now(),
  unique (conversation_id, sequence_no)
);

create table if not exists error_occurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  scenario_session_id uuid not null references scenario_sessions(id),
  source_message_id uuid references messages(id),
  skill_id uuid references skill_definitions(id),
  category text not null,
  original_text text not null,
  corrected_text text not null,
  confidence double precision not null check (confidence between 0 and 1),
  disputed boolean not null default false,
  analysis_version text,
  created_at timestamptz not null default now()
);

create table if not exists error_patterns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  normalized_key text not null,
  skill_id uuid references skill_definitions(id),
  status text not null default 'candidate',
  occurrence_count int not null default 0,
  recent_success_count int not null default 0,
  priority text not null default 'medium',
  updated_at timestamptz not null default now(),
  unique (user_id, normalized_key)
);

create table if not exists learning_evidence (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  scenario_session_id uuid not null references scenario_sessions(id),
  source_message_id uuid references messages(id),
  skill_id uuid references skill_definitions(id),
  vocabulary_item_id uuid references vocabulary_items(id),
  kind text not null,
  strength double precision not null,
  confidence double precision not null check (confidence between 0 and 1),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists feedback_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  scenario_session_id uuid not null references scenario_sessions(id),
  rank int not null,
  category text not null,
  title text not null,
  explanation_zh text,
  original_text text,
  corrected_text text,
  natural_alternative text,
  confidence double precision,
  user_rating text,
  created_at timestamptz not null default now()
);

create table if not exists review_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  source_type text not null,
  source_id uuid,
  review_type text not null,
  payload jsonb not null,
  due_at timestamptz not null,
  interval_days double precision not null default 1,
  status text not null default 'due',
  last_result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists daily_missions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  local_date date not null,
  mission_type text not null,
  target_id text not null,
  reason text not null,
  estimated_minutes int not null,
  status text not null default 'planned',
  notification_sent_at timestamptz,
  opened_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, local_date)
);

create table if not exists assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  assessment_type text not null,
  estimated_cefr text,
  dimensions jsonb not null default '{}'::jsonb,
  confidence double precision,
  source_scenario_session_id uuid references scenario_sessions(id),
  created_at timestamptz not null default now()
);

create index if not exists idx_review_items_user_due on review_items(user_id, due_at) where status = 'due';
create index if not exists idx_daily_missions_user_date on daily_missions(user_id, local_date);
create index if not exists idx_error_occurrences_user on error_occurrences(user_id, created_at desc);
create index if not exists idx_learning_evidence_user on learning_evidence(user_id, created_at desc);
create index if not exists idx_scenario_sessions_user on scenario_sessions(user_id, created_at desc);

-- TODO before production:
-- 1. Tie user_id to auth.users and add foreign keys.
-- 2. Enable and test row level security policies.
-- 3. Add retention/deletion jobs for raw audio/transcripts.
-- 4. Add updated_at triggers.
-- 5. Add enum/check constraints after product values stabilize.
