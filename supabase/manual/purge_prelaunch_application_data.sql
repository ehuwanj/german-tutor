-- MANUAL OPERATION — this file is intentionally outside migrations/.
-- One-time pre-launch reset authorized with the 40-Scenario catalog replacement.
--
-- This deliberately removes every application-owned row, including obsolete
-- content, test fixtures, learner profiles, transcripts, derived learning
-- state, operational rows, and audit rows. Authentication identities are kept:
-- deleting accounts is a separate user-facing operation with processor cleanup.
--
-- TRUNCATE is used instead of row-by-row DELETE because several audit tables are
-- append-only by trigger. CASCADE covers foreign keys without weakening them.

truncate table
  public.notification_sends,
  public.push_tokens,
  public.usage_reconciliations,
  public.usage_ledger,
  public.entitlements,
  public.command_idempotency,
  public.learner_state_mutations,
  public.ai_output_quarantine,
  public.ai_executions,
  public.audio_assets,
  public.assessments,
  public.daily_missions,
  public.review_items,
  public.feedback_items,
  public.learning_evidence,
  public.error_patterns,
  public.error_occurrences,
  public.session_analyses,
  public.hint_events,
  public.messages,
  public.conversations,
  public.scenario_objective_checks,
  public.scenario_sessions,
  public.vocabulary_states,
  public.skill_state_snapshots,
  public.skill_states,
  public.learning_goals,
  public.learner_profiles,
  public.scenario_definitions,
  public.vocabulary_items,
  public.skill_definitions,
  public.deletion_audit,
  public.job_executions
restart identity cascade;
