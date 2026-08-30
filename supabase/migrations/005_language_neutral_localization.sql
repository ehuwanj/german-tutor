-- Make learner language and authored localization extensible without adding a
-- column for every new language. Existing Chinese/German columns remain during
-- the compatibility window; new code should prefer the JSONB maps.

alter table learner_profiles
  add column native_languages text[] not null default array['zh-CN']::text[],
  add constraint learner_profiles_explanation_language_bcp47
    check (explanation_language ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  add constraint learner_profiles_has_native_language
    check (cardinality(native_languages) between 1 and 5);

update learner_profiles
set native_languages = array[explanation_language]
where native_languages = array['zh-CN']::text[]
  and explanation_language <> 'zh-CN';

alter table skill_definitions
  add column localized_names jsonb not null default '{}'::jsonb,
  add constraint skill_definitions_localized_names_object
    check (jsonb_typeof(localized_names) = 'object');

update skill_definitions
set localized_names = jsonb_build_object('de-DE', name_de, 'zh-CN', name_zh);

alter table vocabulary_items
  add column localized_glosses jsonb not null default '{}'::jsonb,
  add constraint vocabulary_items_localized_glosses_object
    check (jsonb_typeof(localized_glosses) = 'object');

update vocabulary_items
set localized_glosses = case
  when gloss_zh is null then '{}'::jsonb
  else jsonb_build_object('zh-CN', gloss_zh)
end;

alter table scenario_definitions
  add column localized_titles jsonb not null default '{}'::jsonb,
  add constraint scenario_definitions_localized_titles_object
    check (jsonb_typeof(localized_titles) = 'object');

update scenario_definitions
set localized_titles = jsonb_build_object('de-DE', title_de, 'zh-CN', title_zh);

alter table feedback_items
  add column language_tag text,
  add column title text,
  add column explanation text;

update feedback_items f
set language_tag = coalesce(p.explanation_language, 'zh-CN'),
    title = f.title_zh,
    explanation = f.explanation_zh
from learner_profiles p
where p.user_id = f.user_id;

update feedback_items
set language_tag = coalesce(language_tag, 'zh-CN'),
    title = coalesce(title, title_zh),
    explanation = coalesce(explanation, explanation_zh)
where language_tag is null or title is null;

alter table feedback_items
  alter column language_tag set default 'zh-CN',
  alter column language_tag set not null,
  alter column title set default '',
  alter column title set not null,
  add constraint feedback_items_language_tag_bcp47
    check (language_tag ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$');

create or replace function populate_localized_feedback_fields() returns trigger
language plpgsql as $$
begin
  select explanation_language into new.language_tag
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

create trigger trg_feedback_items_localized_fields
  before insert or update of title_zh, explanation_zh, user_id
  on feedback_items
  for each row execute function populate_localized_feedback_fields();
