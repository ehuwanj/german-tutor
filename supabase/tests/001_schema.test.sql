begin;

select plan(27);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002');

select has_column('public', 'learner_profiles', 'learner_language',
  'learner profile stores one selected learner language');
select has_column('public', 'scenario_definitions', 'localized_titles',
  'scenario titles use a language-neutral localization map');
select hasnt_column('public', 'skill_definitions', 'name_zh',
  'skills have no Chinese-specific name column');
select hasnt_column('public', 'vocabulary_items', 'gloss_zh',
  'vocabulary has no Chinese-specific gloss column');
select hasnt_column('public', 'scenario_definitions', 'title_zh',
  'scenarios have no Chinese-specific title column');
select hasnt_column('public', 'feedback_items', 'title_zh',
  'feedback has no Chinese-specific title column');
select has_column('public', 'feedback_items', 'title',
  'feedback uses a language-neutral title column');

insert into learner_profiles (user_id, learner_language)
values ('00000000-0000-4000-8000-000000000001', 'fr-FR');

select is(
  (select learner_language from learner_profiles
   where user_id = '00000000-0000-4000-8000-000000000001'),
  'fr-FR',
  'the selected learner language round-trips'
);
select throws_ok(
  $$update learner_profiles set learner_language = 'not a locale'
    where user_id = '00000000-0000-4000-8000-000000000001'$$,
  '23514', null, 'learner language must be a BCP 47-shaped tag'
);

insert into scenario_definitions (
  id, scenario_key, version, content_hash, title_de, localized_titles, domain,
  cefr_min, cefr_max, estimated_minutes, learner_role, tutor_role, setting,
  objectives, success_criteria, min_meaningful_spoken_turns,
  max_duration_seconds, opening_de, is_active
) values (
  '10000000-0000-4000-8000-000000000001', 'test.owner-boundary', 1,
  'test-hash', 'Test', '{"de-DE":"Test"}', 'housing', 'B1', 'B2', 5, 'learner',
  'landlord', 'office', '[]', '{}', 3, 300, 'Guten Tag', true
);

insert into scenario_sessions (
  id, user_id, scenario_definition_id, scenario_version
) values (
  '20000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001', 1
);

select throws_ok(
  $$insert into conversations (user_id, scenario_session_id)
    values ('00000000-0000-4000-8000-000000000002',
            '20000000-0000-4000-8000-000000000001')$$,
  '23503', null, 'child ownership must match its session'
);

insert into conversations (id, user_id, scenario_session_id) values (
  '30000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000001'
);

select throws_ok(
  $$insert into messages (conversation_id, user_id, role, modality,
                          utterance_class, sequence_no)
    values ('30000000-0000-4000-8000-000000000001',
            '00000000-0000-4000-8000-000000000002',
            'learner', 'speech', 'meaningful', 1)$$,
  '23503', null, 'message ownership must match its conversation'
);

select throws_ok(
  $$update scenario_sessions set scenario_version = 2
    where id = '20000000-0000-4000-8000-000000000001'$$,
  'P0001', null, 'scenario version is immutable'
);
select lives_ok(
  $$update scenario_sessions set state = 'briefed'
    where id = '20000000-0000-4000-8000-000000000001'$$,
  'session state remains mutable'
);

insert into scenario_sessions (
  id, user_id, scenario_definition_id, scenario_version, state
) values (
  '20000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001', 1, 'roleplay_active'
);
select throws_ok(
  $$insert into scenario_sessions (
      user_id, scenario_definition_id, scenario_version, state
    ) values (
      '00000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000001', 1, 'retry_active')$$,
  '23505', null, 'partial index permits one active session per user'
);

select throws_ok(
  $$insert into error_patterns (
      user_id, normalized_key, category, status, distinct_session_count
    ) values (
      '00000000-0000-4000-8000-000000000001', 'test',
      'verb.conjugation', 'active', 1)$$,
  '23514', null, 'active pattern requires two sessions'
);

insert into ai_executions (
  id, user_id, prompt_key, prompt_version, model_id, status, idempotency_key
) values (
  '40000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'session-analysis', 'p1.0', 'fake', 'succeeded', 'analysis:test'
);
select throws_ok(
  $$update ai_executions set latency_ms = 1
    where id = '40000000-0000-4000-8000-000000000001'$$,
  'P0001', null, 'AI execution audit is append-only'
);

insert into learner_state_mutations (
  user_id, entity_table, entity_key, operation, cause, learning_rules_version
) values (
  '00000000-0000-4000-8000-000000000001', 'skill_states', 'test',
  'insert', 'baseline_assessment', 1
);
select throws_ok(
  $$delete from learner_state_mutations where entity_key = 'test'$$,
  'P0001', null, 'learner-state audit is append-only'
);

insert into deletion_audit (request_id, subject_user_id, request_kind, event_kind)
values (
  '60000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'audio_purge', 'requested'
);
select throws_ok(
  $$update deletion_audit set event_kind = 'completed'$$,
  'P0001', null, 'deletion audit is append-only'
);

insert into command_idempotency (
  idempotency_key, user_id, endpoint, request_fingerprint
) values (
  'command:test', '00000000-0000-4000-8000-000000000001', '/test', 'abc'
);
select throws_ok(
  $$insert into command_idempotency (
      idempotency_key, user_id, endpoint, request_fingerprint
    ) values (
      'command:test', '00000000-0000-4000-8000-000000000001', '/test', 'abc')$$,
  '23505', null, 'command idempotency key rejects replay'
);

select is((select public from storage.buckets where id = 'learner-audio'),
  false, 'learner audio bucket is private');
select is((select file_size_limit from storage.buckets where id = 'learner-audio'),
  10485760::bigint, 'learner audio size is bounded');
select ok(not has_table_privilege('authenticated', 'feedback_items', 'UPDATE'),
  'authenticated cannot update feedback directly');
select ok(has_table_privilege('app_api', 'feedback_items', 'UPDATE'),
  'API role can write a feedback rating');
select ok(not has_table_privilege('app_api', 'learner_state_mutations', 'UPDATE'),
  'API role cannot rewrite learner-state audit');
select ok(has_table_privilege('app_background', 'learner_state_mutations', 'INSERT'),
  'background role can append learner-state audit');
select ok(not has_table_privilege('app_background', 'learner_profiles', 'UPDATE'),
  'background role cannot modify learner profiles');

delete from auth.users where id = '00000000-0000-4000-8000-000000000001';
select is((select count(*) from scenario_sessions
  where user_id = '00000000-0000-4000-8000-000000000001'),
  0::bigint, 'account deletion cascades through sessions');

select * from finish();
rollback;
