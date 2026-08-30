-- The current API composition executes analysis in-process when Cloud Tasks is
-- not configured. Grant only the derived-learning writes used by that fallback
-- and by the authenticated feedback-dispute path. Production should move these
-- analysis writes to a separately credentialed app_background service.

grant insert, update on
  session_analyses,
  error_occurrences,
  error_patterns,
  learning_evidence,
  ai_output_quarantine
to app_api;

grant insert on learner_state_mutations to app_api;
