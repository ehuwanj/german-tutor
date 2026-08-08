# Learning Architecture v1

## 1. Purpose

The Learning Architecture defines how the product turns conversations into durable improvement. It is the product’s core system, above any specific LLM or speech provider.

## 2. Learning philosophy

1. **Production before passive consumption.** The app optimizes for active spoken retrieval.
2. **Communication before perfection.** Successful meaning comes first; feedback then improves accuracy and naturalness.
3. **Focused correction.** A learner can act on 1–3 important issues better than 15 transcript annotations.
4. **Retrieval and reuse.** Seeing a correction is not learning; producing it later without support is stronger evidence.
5. **Spaced, contextual recurrence.** Weak items return after delay and in different Scenarios.
6. **Desirable difficulty.** Hints decrease as mastery grows; scenarios become less scaffolded.
7. **Continuous assessment.** CEFR/skill estimates evolve from accumulated evidence.
8. **Metacognitive clarity.** The learner should understand what they are improving and why an activity is recommended.
9. **B1-to-B2 transfer.** Initial practice moves learners from predictable survival exchanges toward longer, less scripted turns: explaining, clarifying, negotiating, justifying, and responding to follow-up questions.

## 3. Learner model

A single CEFR label is insufficient. Use a multi-dimensional model.

### 3.1 Dimensions

- Speaking fluency
- Listening comprehension
- Grammar
- Active vocabulary
- Passive vocabulary (secondary in MVP)
- Pronunciation / comprehensibility
- Pragmatic naturalness
- Communication functions
- Scenario/domain competence
- Confidence / support dependency (careful: infer from interaction evidence, not personality claims)

For launch, pronunciation evidence is coarse by default. Store a specific phonetic or prosodic target only when the speech signal and assessment method support a sufficiently reliable, localized judgment; otherwise record comprehensibility evidence without inventing a precise cause.

### 3.2 Skill graph

Example hierarchy:

```text
German
├── Grammar
│   ├── Cases
│   │   ├── Akkusativ
│   │   └── Dativ
│   ├── Word order
│   │   ├── main clause
│   │   ├── subordinate clause: weil/dass/obwohl
│   │   └── verb brackets
│   ├── Tense/aspect
│   └── Prepositions
├── Communication functions
│   ├── request
│   ├── clarify
│   ├── disagree politely
│   ├── explain a problem
│   ├── negotiate
│   └── tell a story
├── Domains
│   ├── work
│   ├── housing
│   ├── healthcare
│   ├── administration
│   └── social
├── Vocabulary themes
└── Pronunciation
```

### 3.3 Skill state

Each learner-skill pair stores:

- mastery score (internal 0–1);
- evidence count;
- confidence in estimate;
- last practiced;
- last successful unassisted production;
- recent trend;
- next review time;
- source evidence IDs.

Do not surface an exact number when confidence is low.

## 4. Evidence model

Learning state changes only from evidence.

### Strong evidence

- unassisted correct spoken production in an appropriate context;
- successful completion of a communicative task requiring the skill;
- repeated correct production across different Scenarios.

### Medium evidence

- correct answer after a lightweight hint;
- correct controlled spoken drill;
- self-correction.

### Weak evidence

- recognition/multiple choice;
- model answer repetition immediately after seeing it;
- AI inference without enough transcript evidence.

### Negative evidence

- repeated same-category spoken error;
- inability after hints;
- misunderstanding that blocks task completion.

## 5. Error model

Separate observation from pattern.

### ErrorOccurrence

One observed event:

```text
original: "Ich warte für den Bus."
corrected: "Ich warte auf den Bus."
category: preposition
skill: verb-preposition/warten-auf
confidence: 0.97
context: scenario_session_id + message_id
```

### ErrorPattern

Aggregated hypothesis:

```text
pattern: warten auf + Akkusativ
occurrences: 4
recent_successes: 1
mastery impact: medium
priority: high
```

Promotion rule example:

- one occurrence → record evidence only;
- 2–3 independent occurrences → candidate pattern;
- repeated occurrence across sessions → active weakness;
- multiple successful unassisted productions → decay/resolve pattern.

Exact thresholds should be tuned through evaluation.

## 6. Vocabulary model

A vocabulary item state progresses through evidence, not a boolean learned flag.

Possible states:

```text
unknown → recognized → understood → recalled → produced → reliable
```

Store signals:

- times encountered;
- times understood;
- times recalled;
- spoken correct production count;
- spoken incorrect production count;
- hint dependency;
- contexts/domains;
- last seen / last produced;
- next review.

The most valuable transition is into spontaneous production.

## 7. Mastery engine

MVP should use transparent heuristics rather than a black-box model.

Inputs can include:

- correctness;
- spoken vs typed;
- unassisted vs hint level;
- context difficulty;
- audio/signal quality and assessor confidence for pronunciation evidence;
- time since prior practice;
- repeated evidence across sessions;
- self-correction;
- communicative success.

Illustrative update logic:

```text
unassisted spoken success      strong positive
spoken success after hint 1    medium positive
spoken success after full cue  weak positive
recognition success            very weak positive
clear repeated error           negative
single ambiguous error         near-zero until confirmed
```

Mastery is a probability-like internal state, not an official CEFR certification.

## 8. Review scheduling

Prioritize items that are:

- important to learner goals;
- weak but learnable;
- recently corrected and due for recall;
- repeatedly wrong;
- useful across many Scenarios.

Review spacing increases after successful unassisted production and shrinks after failure.

A simple MVP cadence can begin with: same session retry → next day → 3 days → 7 days → 14 days, adjusted by performance.

## 9. Core learning session

```text
PREPARE
  determine objective + target skills
      ↓
BRIEF
  learner understands task
      ↓
ROLEPLAY
  4–8+ meaningful spoken learner turns
      ↓
ASSESS
  task outcome + transcript/speech evidence
      ↓
FOCUS
  select top feedback
      ↓
RETRY
  learner speaks corrected language
      ↓
COMMIT
  update learning evidence/memory
      ↓
SCHEDULE
  review + future scenario reuse
```

## 10. Adaptive planner

The planner selects:

- Scenario;
- difficulty;
- role persona;
- target skills;
- target vocabulary;
- support level;
- review items to weave in.

Candidate scoring should consider:

```text
relevance to active goal
+ due learning targets
+ weakness priority
+ need for spoken production
+ novelty
- recent repetition
- excessive difficulty
- excessive session length
```

## 11. Difficulty adaptation

Adjust difficulty via:

- AI speaking speed;
- vocabulary complexity;
- response length;
- degree of explicit prompting;
- number of target skills;
- availability of hints;
- conversation unpredictability;
- task constraints.

Do not adapt only by changing CEFR labels.

## 12. Daily learning policy

Each day should offer one low-friction entry point. If the learner has not practiced recently, prioritize easy re-entry over punishment or a difficult catch-up plan.

Possible policy:

- practiced yesterday + item due → short recall + Scenario;
- inactive 3–7 days → familiar high-success Scenario;
- inactive longer → friendly restart, no backlog overload;
- high speaking streak → slightly more challenging mission.

## 13. Long-term extensibility

The following abstractions may later generalize to child learning products:

- SkillDefinition / SkillState
- LearningEvidence
- Mastery updates
- Adaptive planner
- Session state machine
- Review scheduler
- Evaluation framework

Do not make them subject-agnostic at the cost of German product quality today. Prefer clean interfaces and German-first implementation.
