-- Run after examples/rest-demo.sh. The script deliberately leaves demo data
-- in PostgreSQL. Restricting by the synthetic email domain avoids real users.

select u.id, u.email, p.self_reported_cefr, p.correction_mode,
       p.preferred_session_minutes, p.timezone, p.window_kind
from auth.users u
left join public.learner_profiles p on p.user_id = u.id
where u.email like 'demo.%@example.test'
order by u.created_at desc;

select u.email, g.goal_key, g.status, g.priority
from auth.users u
join public.learning_goals g on g.user_id = u.id
where u.email like 'demo.%@example.test'
order by u.email, g.priority desc;

select u.email, s.id, d.scenario_key, s.state,
       s.meaningful_spoken_turns, s.learner_speaking_seconds,
       s.task_success, s.created_at, s.completed_at
from auth.users u
join public.scenario_sessions s on s.user_id = u.id
join public.scenario_definitions d on d.id = s.scenario_definition_id
where u.email like 'demo.%@example.test'
order by s.created_at desc;

select u.email, m.modality, m.utterance_class, m.transcript,
       m.speech_ms, m.source_trust
from auth.users u
join public.messages m on m.user_id = u.id
where u.email like 'demo.%@example.test'
order by m.created_at;

select u.email,
       count(distinct a.id) as analyses,
       count(distinct f.id) as feedback_items,
       count(distinct e.id) as evidence_rows,
       count(distinct r.id) as review_items,
       count(distinct mut.id) as audited_state_mutations
from auth.users u
left join public.session_analyses a on a.user_id = u.id
left join public.feedback_items f on f.user_id = u.id
left join public.learning_evidence e on e.user_id = u.id
left join public.review_items r on r.user_id = u.id
left join public.learner_state_mutations mut on mut.user_id = u.id
where u.email like 'demo.%@example.test'
group by u.email
order by u.email;

select u.email, f.rank, f.category, f.user_rating,
       eo.disputed as occurrence_disputed
from auth.users u
join public.feedback_items f on f.user_id = u.id
left join public.error_occurrences eo on eo.id = f.error_occurrence_id
where u.email like 'demo.%@example.test'
order by u.email, f.rank;

select u.email, r.review_type, r.status, r.interval_index,
       r.attempt_count, r.due_at, r.last_result
from auth.users u
join public.review_items r on r.user_id = u.id
where u.email like 'demo.%@example.test'
order by u.email, r.created_at;

select u.email, c.endpoint, c.state, c.response_status, c.created_at
from auth.users u
join public.command_idempotency c on c.user_id = u.id
where u.email like 'demo.%@example.test'
order by c.created_at;

select u.email, q.item_kind, q.reason, q.created_at
from auth.users u
join public.ai_output_quarantine q on q.user_id = u.id
where u.email like 'demo.%@example.test'
order by q.created_at;
