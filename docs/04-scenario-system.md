# Scenario System v1

## 1. Definition

A Scenario is a structured speaking exercise representing a real communicative situation. It is not merely a prompt like “talk about restaurants.”

## 2. ScenarioDefinition schema

Required conceptual fields:

- id / version
- title (zh/de)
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

An objective is an object, not a sentence. Each objective carries `key`, `required`, learner-facing `textZh`, and one or more `checks`. A check has a `checkKey`, a `type` of `learner_produced` / `tutor_provided` / `either`, and a `matcher` of kind `lexical_any`, `lexical_all`, `lexical_regex`, or `semantic`.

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

The launch wedge contains ten curated Scenario families. Each family can later have multiple objectives and difficulty variants.

| Priority | Scenario family | Example launch objective | B1 → B2 capability |
|---|---|---|---|
| 1 | Landlord / Hausverwaltung | Report a broken heater, explain impact, agree next steps | describe, justify urgency, negotiate |
| 2 | Doctor | Describe symptoms and answer follow-up questions | narrate timeline, qualify severity, clarify |
| 3 | Bürgeramt / Ausländerbehörde | Clarify a missing document and next step | request clarification, paraphrase official language |
| 4 | Telephone appointment | Make or reschedule an appointment | repair misunderstandings, confirm details |
| 5 | Work meeting | Give a status update and respond to a concern | structure longer turns, justify, disagree politely |
| 6 | Restaurant | Resolve a wrong order or make a specific request | complain politely, propose resolution |
| 7 | DHL / parcel delivery | Locate a parcel or explain a failed delivery | provide details, ask targeted follow-ups |
| 8 | Car repair workshop | Explain a fault and clarify estimate/timeline | describe symptoms, compare options, confirm cost |
| 9 | Kita / school | Discuss an absence, concern, or appointment | explain context, ask about expectations, agree action |
| 10 | Supermarket | Ask about a product or resolve a checkout/return issue | specify needs, clarify policy, respond spontaneously |

Catalog rules:

- The family label is not itself a complete Scenario; each definition still requires one concrete objective and success criteria.
- Phone and administration variants should deliberately train clarification and repetition strategies.
- B2 variants increase unpredictability, follow-up depth, polite negotiation, and length of learner turns rather than merely adding rare vocabulary.
- Initial vertical slice: select 5–8 representative definitions across the ten families. Public MVP: at least one quality-assured definition for every family.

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
