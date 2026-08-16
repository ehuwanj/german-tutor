-- Step 9 pedagogical closure payloads. These are validated, learner-facing
-- outputs, not raw provider responses or transcript history.
alter table session_analyses
  add column strength jsonb,
  add column retry_task jsonb,
  add column satisfied_semantic_checks jsonb not null default '[]'::jsonb;

alter table session_analyses add constraint session_analysis_strength_shape
  check (strength is null or jsonb_typeof(strength) = 'object');
alter table session_analyses add constraint session_analysis_retry_shape
  check (retry_task is null or jsonb_typeof(retry_task) = 'object');
alter table session_analyses add constraint session_analysis_checks_shape
  check (jsonb_typeof(satisfied_semantic_checks) = 'array');
