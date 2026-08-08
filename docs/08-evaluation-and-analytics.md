# Evaluation & Analytics v1

## 1. Why evaluation is a first-class feature

A conventional app can pass UI tests while an AI tutor quietly teaches bad German. Evaluation must cover pedagogy and model behavior, not only software correctness.

## 2. Evaluation layers

### 2.1 Software tests

- session state transitions;
- mastery update logic;
- review scheduling;
- notification scheduling/time zones;
- permission and deletion flows;
- schema validation.

### 2.2 AI offline evaluations

Create a golden dataset of representative learner turns and sessions.

Rubrics:
- correction correctness;
- error-category correctness;
- feedback usefulness;
- CEFR/difficulty appropriateness;
- role consistency;
- conversation naturalness;
- tutor verbosity;
- whether feedback is over-corrective;
- whether private irrelevant details are incorrectly promoted to memory;
- structured-output completeness.

### 2.3 End-to-end learning simulations

Synthetic profiles such as:
- A2 learner with weak Dativ;
- B1 learner with repeated subordinate-clause word order errors;
- B2 workplace learner with unnatural directness;
- learner who frequently uses hints;
- learner returning after inactivity.

Verify that recommendations and memory changes are sensible across sessions.

## 3. Golden dataset target

Start with ~100 carefully curated learner utterances plus 20–30 full Scenario transcripts. Grow toward a few hundred cases before scaling prompts/models aggressively.

Include:
- correct German that should NOT be corrected;
- ambiguous cases;
- common Chinese-speaker transfer errors;
- colloquial but valid German;
- different CEFR levels;
- speech transcription noise.

## 4. Production feedback loop

Capture:
- feedback helpful/not helpful;
- “not an error” dispute;
- retry success;
- session abandonment;
- hint usage;
- repeated future outcome.

A correction that the learner later produces correctly is stronger validation than a simple thumbs-up.

## 5. Core metrics

### Speaking
- meaningful learner speaking minutes/week;
- meaningful spoken turns/session;
- average learner:tutor speech ratio;
- session completion.

### Learning
- repeat error frequency;
- unassisted production success after review;
- hint dependency reduction;
- active vocabulary production;
- SkillState improvement with evidence confidence.

### Engagement
- Daily Mission start/completion;
- D1/D7/D30;
- sessions/week;
- notification conversion;
- notification opt-out.

### AI quality
- disputed correction rate;
- structured-output validation failure;
- tutor overtalk rate;
- role break rate;
- latency/error rate.

## 6. Experimentation

Good A/B test subjects:
- Daily Mission copy and duration;
- feedback count (1 vs 3 issues);
- immediate recast frequency;
- hint ladder presentation;
- Today screen recommendation explanation;
- spaced review intervals.

Avoid optimizing purely for time-in-app if learning evidence worsens.
