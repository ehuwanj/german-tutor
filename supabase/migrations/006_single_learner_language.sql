-- A learner selects one support/explanation language. Other languages are
-- alternative values, not a simultaneous list of native languages.

alter table learner_profiles
  rename column explanation_language to learner_language;

alter table learner_profiles
  drop constraint learner_profiles_explanation_language_bcp47,
  drop constraint learner_profiles_has_native_language,
  drop column native_languages,
  add constraint learner_profiles_learner_language_bcp47
    check (learner_language ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$');

create or replace function populate_localized_feedback_fields() returns trigger
language plpgsql as $$
begin
  select learner_language into new.language_tag
  from learner_profiles where user_id = new.user_id;
  new.language_tag := coalesce(new.language_tag, 'zh-CN');
  if new.title is null or new.title = '' then
    new.title := new.title_zh;
  end if;
  if new.explanation is null then
    new.explanation := new.explanation_zh;
  end if;
  return new;
end
$$;
