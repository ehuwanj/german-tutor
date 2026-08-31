# Curated learning content

This directory is the version-controlled source for authored teaching material and AI prompts. Content supplies a curated learning skeleton; models may generate constrained variations but may not invent objectives or learning policy.

## Layout

| Path | Purpose |
| --- | --- |
| `scenarios/` | Versioned real-world Scenario definitions, objectives, checks, roles, difficulty, and speaking requirements. |
| `skills/` | Canonical skill taxonomy referenced by scenarios and learner state. |
| `expressions/` | Canonical vocabulary/expression definitions and normalized keys. |
| `prompts/` | Versioned provider-neutral prompt text plus `prompt-lock.json` integrity metadata. |

## Authoring workflow

1. Add a new immutable version rather than editing published semantics in place.
2. Keep keys and versions consistent with filenames.
3. Reference only defined skill and expression keys.
4. Ensure every Scenario requires genuine learner speech, supports multiple turns, and leads to feedback and a spoken retry.
5. Run validation, pedagogical review, and native-German review before release.
6. Seed validated content into Postgres using an idempotent release workflow.

Validate from the repository root:

```powershell
npm run validate:content
npm run validate:prompts
```

After an intentional prompt edit, update the lock with `npm run lock:prompts`, review the diff, and run the evaluation gates. Prompt/model versions must remain observable so results can be reproduced.

The current authored seed catalog contains 40 Scenarios: five in each of the
eight launch domains in `docs/04-scenario-system.md` §8. Definitions remain
inactive unless included in the environment's
`CONTENT_ACTIVE_SCENARIOS` allowlist (or seeded explicitly with `--activate-all`).

## Scenario catalog

Every catalog entry is a speaking scenario for B1–B2 learners. The format column shows the estimated duration and the deterministic minimum number of meaningful learner speech turns; satisfying the turn minimum alone does not complete a scenario. The learner must also meet every required objective through server-evaluated evidence, receive focused feedback, and perform a spoken retry.

Authored, active, and tested are different states:

- **Authored** means a versioned JSON definition exists in `content/scenarios/` and passes content validation.
- **Active** means that exact scenario version was seeded and enabled in the target environment.
- **Integration-tested** means a realistic transcript fixture exercises its complete REST lifecycle. The current real-cloud suite uses representative housing, healthcare, and workplace scenarios; it also checks the deployed catalog, but it does not run all 40 scenarios through the LLM on every invocation.

### Administration

| Scenario key | German title | Required learner outcomes | Format |
| --- | --- | --- | --- |
| `administration.address_registration` | Den Wohnsitz beim Bürgeramt anmelden | State the request; clarify required documents; confirm the outcome | 8 min; ≥ 5 spoken turns |
| `administration.application_status` | Nach dem Stand eines Antrags fragen | Request status; understand the processing stage; confirm timing and follow-up | 7 min; ≥ 5 spoken turns |
| `administration.immigration_office` | Mit der Ausländerbehörde sprechen | Explain the purpose; clarify official language; confirm next steps | 9 min; ≥ 6 spoken turns |
| `administration.required_documents` | Fehlende oder erforderliche Unterlagen klären | Identify missing items; clarify document format; confirm submission details | 7 min; ≥ 5 spoken turns |
| `administration.tax_question` | Eine Steuer- oder Verwaltungsfrage klären | Identify the question; clarify the required action; summarize the procedure | 9 min; ≥ 6 spoken turns |

### Career

| Scenario key | German title | Required learner outcomes | Format |
| --- | --- | --- | --- |
| `career.common_interview_questions` | Typische Interviewfragen beantworten | Explain motivation; substantiate a strength; handle a development question | 9 min; ≥ 6 spoken turns |
| `career.interview_introduction` | Sich im Vorstellungsgespräch vorstellen | Give a structured overview; connect experience to the role; explain motivation | 8 min; ≥ 5 spoken turns |
| `career.performance_development` | Ein Leistungs- oder Entwicklungsgespräch führen | Reflect on performance; engage with feedback; propose a development goal | 10 min; ≥ 6 spoken turns |
| `career.salary_conditions` | Gehalt und Arbeitsbedingungen besprechen | State an expectation; clarify the package; negotiate conditions | 9 min; ≥ 6 spoken turns |
| `career.work_experience` | Berufserfahrung erklären | Explain responsibilities; give an example; reflect on the experience | 9 min; ≥ 6 spoken turns |

### Daily life

| Scenario key | German title | Required learner outcomes | Format |
| --- | --- | --- | --- |
| `daily_life.appointment_by_phone` | Einen Termin telefonisch vereinbaren | Request an appointment; negotiate a slot; confirm details | 7 min; ≥ 5 spoken turns |
| `daily_life.ordering_food` | Im Café oder Restaurant bestellen | Ask a menu question; order food and a drink; handle a follow-up choice | 7 min; ≥ 5 spoken turns |
| `daily_life.parcel_problem` | Ein Paket- oder Lieferproblem klären | Explain the problem; ask targeted location questions; confirm resolution | 8 min; ≥ 5 spoken turns |
| `daily_life.shop_help` | Im Geschäft um Hilfe bitten | Describe the need; ask about availability or location; evaluate options | 6 min; ≥ 5 spoken turns |
| `daily_life.small_talk_strangers` | Small Talk mit Fremden | Open naturally; ask a contextual follow-up; close politely | 6 min; ≥ 5 spoken turns |

### Family and children

| Scenario key | German title | Required learner outcomes | Format |
| --- | --- | --- | --- |
| `family_children.call_in_sick` | Ein Kind krankmelden | Report the absence; provide proportionate context; confirm follow-up | 6 min; ≥ 5 spoken turns |
| `family_children.development_performance` | Entwicklung oder schulische Leistung besprechen | Clarify the observation; share context; agree a support plan | 10 min; ≥ 6 spoken turns |
| `family_children.other_parents` | Mit anderen Eltern in Schule oder auf dem Spielplatz sprechen | Open the conversation; ask about shared context; maintain boundaries | 7 min; ≥ 5 spoken turns |
| `family_children.parent_teacher_meeting` | An einem Eltern-Lehrer-Gespräch teilnehmen | Discuss strengths; clarify a concern; create a joint plan | 10 min; ≥ 6 spoken turns |
| `family_children.school_staff` | Mit Kita- oder Schulpersonal sprechen | Raise the topic; clarify expectations; agree next actions | 8 min; ≥ 5 spoken turns |

### Healthcare

| Scenario key | German title | Required learner outcomes | Format |
| --- | --- | --- | --- |
| `healthcare.describe_symptoms` | Beschwerden beim Arzt beschreiben | Describe symptoms; explain their course; explain practical impact | 8 min; ≥ 5 spoken turns |
| `healthcare.doctor_appointment` | Einen Arzttermin vereinbaren | Request an appointment; answer basic triage questions; confirm details | 7 min; ≥ 5 spoken turns |
| `healthcare.family_member_doctor` | Ein Familienmitglied zum Arzt begleiten | Report observations; support the consultation; confirm the care plan | 9 min; ≥ 6 spoken turns |
| `healthcare.pharmacy_medicine` | Medikamente in der Apotheke kaufen | Explain the need; answer safety questions; confirm medicine use | 7 min; ≥ 5 spoken turns |
| `healthcare.understand_advice` | Fragen und ärztliche Hinweise verstehen | Answer follow-ups; request clarification; confirm through teach-back | 8 min; ≥ 5 spoken turns |

### Housing

| Scenario key | German title | Required learner outcomes | Format |
| --- | --- | --- | --- |
| `housing.property_management` | Mit der Hausverwaltung kommunizieren | Explain the communal issue; clarify responsibility; confirm case handling | 8 min; ≥ 5 spoken turns |
| `housing.rent_and_utilities` | Miete, Nebenkosten und Abrechnung besprechen | Identify a disputed charge; obtain an explanation; agree a next step | 9 min; ≥ 6 spoken turns |
| `housing.report_repair` | Einen Reparatur- oder Wartungsfall melden | Describe the defect; give a timeline; arrange access | 7 min; ≥ 5 spoken turns |
| `housing.talking_to_landlord` | Mit dem Vermieter sprechen | Raise a concern; respond to the landlord; agree an action | 8 min; ≥ 5 spoken turns |
| `housing.viewing_apartment` | Eine Wohnung besichtigen | Ask about costs; investigate practical details; state interest and ask what happens next | 8 min; ≥ 5 spoken turns |

### Social life

| Scenario key | German title | Required learner outcomes | Format |
| --- | --- | --- | --- |
| `social_life.first_meeting` | Jemanden zum ersten Mal treffen | Introduce oneself; look for common ground; build a connection | 7 min; ≥ 5 spoken turns |
| `social_life.invitations` | Jemanden einladen und auf Einladungen reagieren | Make an invitation; handle the response; confirm the plan | 7 min; ≥ 5 spoken turns |
| `social_life.join_group` | Sich an einem Gruppengespräch beteiligen | Enter naturally; contribute a relevant view; participate collaboratively | 8 min; ≥ 5 spoken turns |
| `social_life.keep_talking` | Ein Gespräch trotz Unsicherheit weiterführen | Gain time naturally; pick up a thread; shift topic smoothly | 7 min; ≥ 5 spoken turns |
| `social_life.weekend_talk` | Über das Wochenende sprechen | Tell a coherent story; add an evaluation; make the exchange reciprocal | 7 min; ≥ 5 spoken turns |

### Workplace

| Scenario key | German title | Required learner outcomes | Format |
| --- | --- | --- | --- |
| `workplace.ask_clarification` | Bei der Arbeit um Klärung bitten | Signal ambiguity; resolve key details; summarize the task | 7 min; ≥ 5 spoken turns |
| `workplace.colleague_small_talk` | Small Talk mit Kolleginnen und Kollegen | Share an appropriate update; ask reciprocally; sustain the exchange | 6 min; ≥ 5 spoken turns |
| `workplace.disagree_politely` | Einer Kollegin oder einem Kollegen höflich widersprechen | Acknowledge the other view; disagree politely; negotiate a compromise | 8 min; ≥ 5 spoken turns |
| `workplace.express_opinion` | Im Meeting eine Meinung vertreten | State a position; support it; handle a challenge | 8 min; ≥ 5 spoken turns |
| `workplace.team_update` | Ein Update im Teammeeting geben | Report progress; identify a blocker or support need; commit to a next step | 8 min; ≥ 5 spoken turns |

## Scenario definition contract

Each JSON file binds a stable `scenarioKey` and immutable version to learner/tutor roles, a privacy-safe fictional setting, required objectives and deterministic checks, target skills and expressions, difficulty controls, hints, opening text, completion conditions, and feedback focus. Runtime code must not replace these authored objectives with model-invented goals.

When adding or revising a scenario:

1. Add an immutable `*.vN.json` definition and update this catalog.
2. Add any new canonical skills or expressions before referencing them.
3. Run `npm run validate:content` and review the generated catalog diff.
4. Add or update realistic REST integration fixtures when the scenario is selected for live LLM coverage.
5. Seed and activate the exact reviewed version in the target environment.

The authoritative authoring and review rules are in [`docs/17-operations-and-content-workflow.md`](../docs/17-operations-and-content-workflow.md); Scenario structure is specified in [`docs/04-scenario-system.md`](../docs/04-scenario-system.md).
