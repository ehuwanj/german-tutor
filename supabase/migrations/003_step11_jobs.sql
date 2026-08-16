-- Step 11: durable job attempts and poison-task visibility.
create table job_executions (
  id uuid primary key default gen_random_uuid(),
  task_name text not null,
  idempotency_key text not null,
  attempt int not null check (attempt >= 1),
  status text not null check (status in ('running','succeeded','retryable_failed','poisoned')),
  error_code text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (task_name,idempotency_key,attempt)
);

create index idx_job_executions_status on job_executions(status,started_at desc);
alter table job_executions enable row level security;
alter table job_executions force row level security;
grant select,insert,update on job_executions to app_background;

comment on table job_executions is
  'Metadata-only task attempt audit. Payloads, tokens, transcripts, and object keys are forbidden.';
