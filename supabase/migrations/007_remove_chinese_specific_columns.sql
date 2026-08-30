-- Pre-release cleanup: localized catalog copy lives in JSONB maps and generated
-- learner feedback uses language-neutral columns tagged with learner_language.

drop trigger if exists trg_feedback_items_localized_fields on feedback_items;

create or replace function populate_localized_feedback_fields() returns trigger
language plpgsql as $$
begin
  select learner_language into new.language_tag
  from learner_profiles where user_id = new.user_id;
  new.language_tag := coalesce(new.language_tag, 'zh-CN');
  return new;
end
$$;

create trigger trg_feedback_items_localized_fields
  before insert or update of user_id
  on feedback_items
  for each row execute function populate_localized_feedback_fields();

alter table skill_definitions drop column name_zh;
alter table vocabulary_items drop column gloss_zh;
alter table scenario_definitions drop column title_zh;
alter table feedback_items
  drop column title_zh,
  drop column explanation_zh;
