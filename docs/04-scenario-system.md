# Scenario System v1

## 1. Definition

A Scenario is a structured speaking exercise representing a real communicative situation. It is not merely a prompt like “talk about restaurants.”

## 2. ScenarioDefinition schema

Required conceptual fields:

- id / version
- German title plus localized learner-facing titles keyed by BCP 47 tag
- domain
- CEFR range
- estimated duration
- learner role
- AI role/persona
- setting
- communicative objective(s)
- success criteria
- minimum meaningful learner speaking turns
- target skills
- optional target vocabulary/expressions
- difficulty controls
- opening line / opening strategy
- allowed hints
- completion conditions
- feedback focus hints

The authoritative machine-readable form is the authored JSON under `content/scenarios/`, enforced by `scripts/validate-content.mjs`. Content references skills and expressions by stable key; the seeder resolves keys to database IDs (decision backlog §0.6).

### 2.1 Objectives are checkable, not prose

An objective is an object, not a sentence. Each objective carries `key`, `required`, learner-facing localized text keyed by BCP 47 tag, and one or more `checks`. Existing v1 content may still use `text` while it is migrated; this is a compatibility field, not the extensibility model. A check has a `checkKey`, a `type` of `learner_produced` / `tutor_provided` / `either`, and a `matcher` of kind `lexical_any`, `lexical_all`, `lexical_regex`, or `semantic`.

This exists so objective completion is **detected deterministically** rather than asserted by a model. Lexical matchers run over finalized transcript turns during roleplay; semantic matchers are resolved by post-session analysis. The full evaluation rule, including which side may satisfy or invalidate a check, is `docs/13-learning-rules.md` §6.

### 2.2 Completion conditions

`completionConditions` states `minMeaningfulSpokenTurns` (must equal the top-level value), `requiredObjectiveKeys` (must contain every objective marked `required`), `maxDurationSeconds`, and `tutorMayCloseScene`. A Scenario cannot be marked completed while either the turn minimum or a required objective check is unsatisfied. What counts as a meaningful spoken turn is defined in `docs/13-learning-rules.md` §2 — it is not left to the provider or the UI.

## 3. ScenarioSession

Runtime state:

- user_id
- scenario_definition_id + version
- selected difficulty
- personalized target skills
- personalized review items to weave in
- state
- utterances
- hint events
- roleplay outcome
- speaking duration
- completion reason
- post-session analysis version

## 4. State machine

```text
CREATED
→ BRIEFED
→ ROLEPLAY_ACTIVE
→ ROLEPLAY_COMPLETE
→ ANALYSIS_PENDING
→ FEEDBACK_READY
→ RETRY_ACTIVE
→ COMPLETED
```

Alternative terminal states:

- ABANDONED
- FAILED_TECHNICAL

## 5. Speaking minimum

A structured Scenario must define a minimum number of meaningful spoken learner turns. Example:

- micro scenario: 3–4 turns;
- normal scenario: 5–8 turns;
- deep scenario: 8–15 turns.

The metric should ignore accidental/noise-only recordings.

## 6. Scenario quality checklist

A good Scenario:

- creates a reason to speak;
- has a clear objective;
- naturally allows multiple turns;
- can vary without losing pedagogical purpose;
- provides a meaningful success/failure outcome;
- can weave in prior weak language;
- has a realistic AI persona;
- does not require obscure factual knowledge.

## 7. Curated skeleton + generated variation

Humans/product define the skeleton. AI may vary:

- exact persona wording;
- follow-up questions;
- names/neutral details;
- difficulty;
- conversational surprises;
- personalized target-language opportunities.

AI must not redefine the Scenario’s learning objective at runtime.

## 8. Launch Scenario catalog (B1 → B2)

The launch catalog contains exactly five concrete Scenarios in each of eight
domains. `npm run validate:content` enforces this 8 × 5 structure.

| Domain | Authored Scenario keys |
|---|---|
| Daily Life | `daily_life.small_talk_strangers`, `daily_life.appointment_by_phone`, `daily_life.ordering_food`, `daily_life.shop_help`, `daily_life.parcel_problem` |
| Housing | `housing.viewing_apartment`, `housing.talking_to_landlord`, `housing.report_repair`, `housing.property_management`, `housing.rent_and_utilities` |
| Healthcare | `healthcare.doctor_appointment`, `healthcare.describe_symptoms`, `healthcare.understand_advice`, `healthcare.pharmacy_medicine`, `healthcare.family_member_doctor` |
| Government & Administration | `administration.address_registration`, `administration.immigration_office`, `administration.required_documents`, `administration.application_status`, `administration.tax_question` |
| Workplace | `workplace.colleague_small_talk`, `workplace.team_update`, `workplace.ask_clarification`, `workplace.express_opinion`, `workplace.disagree_politely` |
| Career | `career.interview_introduction`, `career.work_experience`, `career.common_interview_questions`, `career.salary_conditions`, `career.performance_development` |
| Social Life | `social_life.first_meeting`, `social_life.weekend_talk`, `social_life.join_group`, `social_life.invitations`, `social_life.keep_talking` |
| Family & Children | `family_children.school_staff`, `family_children.development_performance`, `family_children.call_in_sick`, `family_children.other_parents`, `family_children.parent_teacher_meeting` |

Catalog rules:

- Every definition represents one concrete communicative task with three
  checkable objectives, not merely a topic label.
- Each Scenario requires at least five meaningful learner turns and supplies
  easy, standard, and hard conversational conditions.
- B2 difficulty comes from ambiguity, follow-up depth, negotiation, repair, and
  longer connected turns rather than rare vocabulary.
- Healthcare, administration, career, and child-related roleplays use invented
  details and must not invite real identifiers, medical facts, or financial data.
- The pedagogical and native-German review gates in
  `docs/17-operations-and-content-workflow.md` §3.1 still apply before activation.

## 9. Scenario personalization example

Base Scenario: reschedule doctor appointment.

Learner state:
- recurring verb-second/subordinate clause issue;
- recently learned `verschieben`;
- phone clarification weak.

Personalized session:
- AI speaks at B1 speed;
- objective includes successfully using `verschieben`;
- receptionist asks one follow-up requiring a `weil` explanation;
- if learner misses a time, creates a natural clarification opportunity.

## 10. Free conversation

Free conversation is useful but should not replace structured Scenarios. It still has a soft speaking goal and session-end analysis, but fewer success criteria.
