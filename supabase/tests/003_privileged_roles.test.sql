begin;

select plan(10);

-- pgTAP lives in the extensions schema. These test-only grants roll back with
-- the suite and are not part of runtime role capabilities.
grant usage on schema extensions to app_api, app_background, app_deletion;
grant execute on all functions in schema extensions to app_api, app_background, app_deletion;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000021'),
  ('00000000-0000-4000-8000-000000000022');
insert into learner_profiles (user_id, age_confirmed_adult) values
  ('00000000-0000-4000-8000-000000000021', true),
  ('00000000-0000-4000-8000-000000000022', true);
insert into skill_definitions (id, key, category, name_de, localized_names)
values (
  '70000000-0000-4000-8000-000000000001', 'test.role-skill',
  'grammar', 'Test', '{"de-DE":"Test"}'
);
insert into skill_states (user_id, skill_id) values (
  '00000000-0000-4000-8000-000000000021',
  '70000000-0000-4000-8000-000000000001'
);
insert into scenario_definitions (
  id, scenario_key, version, content_hash, title_de, localized_titles, domain,
  cefr_min, cefr_max, estimated_minutes, learner_role, tutor_role, setting,
  objectives, success_criteria, min_meaningful_spoken_turns,
  max_duration_seconds, opening_de, is_active
) values (
  '10000000-0000-4000-8000-000000000021', 'test.roles', 1, 'roles-hash',
  'Test', '{"de-DE":"Test"}', 'housing', 'B1', 'B2', 5, 'learner', 'landlord',
  'office', '[]', '{}', 3, 300, 'Guten Tag', true
);
insert into scenario_sessions (
  id, user_id, scenario_definition_id, scenario_version
) values
  ('20000000-0000-4000-8000-000000000021',
   '00000000-0000-4000-8000-000000000021',
   '10000000-0000-4000-8000-000000000021', 1),
  ('20000000-0000-4000-8000-000000000022',
   '00000000-0000-4000-8000-000000000022',
   '10000000-0000-4000-8000-000000000021', 1);
insert into conversations (id, user_id, scenario_session_id) values (
  '30000000-0000-4000-8000-000000000021',
  '00000000-0000-4000-8000-000000000021',
  '20000000-0000-4000-8000-000000000021'
);
insert into messages (
  id, conversation_id, user_id, role, modality, utterance_class, sequence_no
) values (
  '80000000-0000-4000-8000-000000000021',
  '30000000-0000-4000-8000-000000000021',
  '00000000-0000-4000-8000-000000000021',
  'learner', 'speech', 'meaningful', 1
);
insert into feedback_items (
  id, user_id, scenario_session_id, rank, category, title
) values (
  '50000000-0000-4000-8000-000000000021',
  '00000000-0000-4000-8000-000000000021',
  '20000000-0000-4000-8000-000000000021', 1,
  'verb.conjugation', 'test'
);
insert into ai_executions (
  id, user_id, prompt_key, prompt_version, model_id, status, idempotency_key
) values (
  '40000000-0000-4000-8000-000000000021',
  '00000000-0000-4000-8000-000000000021',
  'session-analysis', 'p1.0', 'fake', 'succeeded', 'roles:test'
);

set local role app_api;
select lives_ok(
  $$update feedback_items set user_rating = 'helpful', rated_at = now()
    where id = '50000000-0000-4000-8000-000000000021'$$,
  'API role can rate feedback through the service boundary'
);
select throws_ok(
  $$insert into conversations (user_id, scenario_session_id)
    values ('00000000-0000-4000-8000-000000000021',
            '20000000-0000-4000-8000-000000000022')$$,
  '23503', null, 'API bypass role still cannot create cross-owner children'
);
select lives_ok(
  $$insert into learner_state_mutations (
      user_id, entity_table, entity_key, operation, cause,
      learning_rules_version
    ) values (
      '00000000-0000-4000-8000-000000000021', 'skill_states', 'forged',
      'insert', 'baseline_assessment', 1)$$,
  'API fallback role can append the audit required by in-process analysis'
);

reset role;
set local role app_background;
select lives_ok(
  $$insert into learner_state_mutations (
      user_id, entity_table, entity_key, operation, cause,
      learning_rules_version
    ) values (
      '00000000-0000-4000-8000-000000000021', 'skill_states', 'valid',
      'insert', 'session_analysis', 1)$$,
  'background role can append learner-state audit'
);
select throws_ok(
  $$update learner_profiles set correction_mode = 'intensive'
    where user_id = '00000000-0000-4000-8000-000000000021'$$,
  '42501', null, 'background role cannot modify learner profiles'
);
select throws_ok(
  $$delete from feedback_items
    where id = '50000000-0000-4000-8000-000000000021'$$,
  '42501', null, 'background role cannot delete learning evidence'
);

reset role;
set local role app_deletion;
select lives_ok(
  $$delete from messages
    where id = '80000000-0000-4000-8000-000000000021'$$,
  'deletion role can purge expired transcripts'
);
select lives_ok(
  $$delete from ai_executions
    where id = '40000000-0000-4000-8000-000000000021'$$,
  'deletion role can purge expired append-only operational audit'
);
select lives_ok(
  $$insert into deletion_audit (
      request_id, subject_user_id, request_kind, event_kind
    ) values (
      '60000000-0000-4000-8000-000000000021',
      '00000000-0000-4000-8000-000000000021',
      'transcript_purge', 'completed')$$,
  'deletion role can append a lifecycle audit event'
);
select throws_ok(
  $$update skill_states set mastery = 0.9
    where user_id = '00000000-0000-4000-8000-000000000021'$$,
  '42501', null, 'deletion role cannot mutate learner state'
);

reset role;
select * from finish();
rollback;
