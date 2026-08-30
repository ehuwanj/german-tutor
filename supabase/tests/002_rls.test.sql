begin;

select plan(10);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000011'),
  ('00000000-0000-4000-8000-000000000012');
insert into learner_profiles (user_id, age_confirmed_adult) values
  ('00000000-0000-4000-8000-000000000011', true),
  ('00000000-0000-4000-8000-000000000012', true);
insert into scenario_definitions (
  id, scenario_key, version, content_hash, title_de, localized_titles, domain,
  cefr_min, cefr_max, estimated_minutes, learner_role, tutor_role, setting,
  objectives, success_criteria, min_meaningful_spoken_turns,
  max_duration_seconds, opening_de, is_active
) values (
  '10000000-0000-4000-8000-000000000011', 'test.rls', 1, 'rls-hash',
  'Test', '{"de-DE":"Test"}', 'housing', 'B1', 'B2', 5, 'learner', 'landlord',
  'office', '[]', '{}', 3, 300, 'Guten Tag', true
);
insert into scenario_sessions (
  id, user_id, scenario_definition_id, scenario_version
) values (
  '20000000-0000-4000-8000-000000000011',
  '00000000-0000-4000-8000-000000000011',
  '10000000-0000-4000-8000-000000000011', 1
);
insert into feedback_items (
  id, user_id, scenario_session_id, rank, category, title
) values (
  '50000000-0000-4000-8000-000000000011',
  '00000000-0000-4000-8000-000000000011',
  '20000000-0000-4000-8000-000000000011', 1,
  'verb.conjugation', 'test'
);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000011","role":"authenticated"}', true);

select is((select count(*) from learner_profiles), 1::bigint,
  'owner sees only own profile');
select is((select count(*) from feedback_items), 1::bigint,
  'owner sees own feedback');
select is((select count(*) from scenario_definitions), 1::bigint,
  'authenticated sees active curated content');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000012","role":"authenticated"}', true);
select is((select count(*) from feedback_items), 0::bigint,
  'non-owner cannot read feedback');
select is((select count(*) from scenario_sessions), 0::bigint,
  'non-owner cannot read sessions');
select throws_ok(
  $$update feedback_items set user_rating = 'helpful'$$,
  '42501', null, 'authenticated cannot rate feedback directly'
);
select throws_ok(
  $$insert into learner_profiles (user_id)
    values ('00000000-0000-4000-8000-000000000012')$$,
  '42501', null, 'authenticated cannot write learner state directly'
);
select is((select count(*) from storage.objects where bucket_id = 'learner-audio'),
  0::bigint, 'authenticated cannot read private audio objects');
select throws_ok(
  $$insert into storage.objects (bucket_id, name, owner_id)
    values ('learner-audio', 'forged/audio.webm',
            '00000000-0000-4000-8000-000000000012')$$,
  '42501', null, 'authenticated cannot upload directly to private audio'
);

reset role;
set local role anon;
select throws_ok(
  $$select * from learner_profiles$$,
  '42501', null, 'anonymous users have no learner-data access'
);

select * from finish();
rollback;
