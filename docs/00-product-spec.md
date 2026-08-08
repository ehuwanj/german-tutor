# Product Spec v1 — AI-native German Speaking Tutor

**Status:** Design baseline  
**Phase:** 1 — German learning only  
**Primary platform:** Mobile  
**Working title / temporary brand:** vmate

---

## 1. Product definition

### 1.1 Vision for Phase 1

Create a private AI German coach that understands how the learner is progressing, gets them to **speak every day**, remembers recurring learning problems, and turns those problems into adaptive real-world practice.

The primary promise is:

> **Speak German in realistic situations, get useful feedback, and practice exactly what you personally need next.**

### 1.2 What the product is

- A speaking-first German learning app.
- An adaptive tutor with persistent learner memory.
- A scenario-based simulator of real communication.
- A daily learning companion that proactively invites practice.
- A system that measures learning evidence over time rather than only usage.

### 1.3 What the product is not

- A generic AI chat app with a German-teacher system prompt.
- A traditional linear course with hundreds of fixed lessons.
- A vocabulary flashcard app.
- A full grammar reference.
- A Personal AI Assistant that remembers broad life details.
- An autonomous agent that sends emails, manages calendars, or takes external actions.

---

## 2. Target user

### 2.1 Primary segment

Chinese-speaking adults who:

- live in Germany or plan to move to Germany;
- are primarily moving from B1 toward B2 (later expansion may support adjacent levels);
- have learned German through classes, books, apps, or self-study;
- can understand more than they can actively say;
- feel slow, nervous, or unnatural in real German conversations;
- want practical communication ability more than gamified completion.

### 2.2 Initial high-value subsegments

1. **B1 daily-life learner** — can handle predictable basics but freezes when real interactions become less scripted, especially on the phone or with landlords, doctors, schools, delivery services, workshops, and public offices.
2. **B1/B2 professional learner** — needs longer, clearer contributions in meetings, better clarification and polite disagreement, and more natural workplace communication.
3. **Exam-adjacent learner** — wants speaking and writing improvement that can later support Goethe/telc-style preparation, though formal exam prep is not MVP-critical.

### 2.3 Jobs to be done

- “I know German, but I need to actually speak it.”
- “I want someone available anytime who will patiently roleplay real situations with me.”
- “I need feedback that tells me the few things that matter most.”
- “I keep making the same mistakes and want the app to remember them.”
- “I often lack motivation; I want the app to pull me into a short useful session every day.”
- “I want proof that my speaking is getting better.”

---

## 3. Product principles

### P1 — Speaking is the primary behavior

A Scenario is not considered meaningfully completed unless the learner produces spoken German. Reading a sample answer, tapping multiple choice, or typing may support a session but cannot replace its core speaking task.

### P2 — Every speaking session closes the feedback loop

A completed Scenario must produce:

1. a communication outcome;
2. focused feedback;
3. examples of improved language;
4. a retry/reuse opportunity;
5. learner-memory updates backed by evidence.

### P3 — Conversation first, correction second

During roleplay, the tutor should avoid interrupting every minor error. It may recast or clarify if the error blocks communication. Most detailed corrections are delivered after the roleplay.

### P4 — Remember the learner, not the private life

Persistent memory is limited to learning-relevant information: skill state, recurring errors, vocabulary state, learning preferences, goals, and learning history. Private facts disclosed inside roleplay are not automatically persisted.

### P5 — Daily proactive invitation

The app does not assume motivation will appear spontaneously. It proactively greets the learner and suggests one small, personalized Daily Mission. The system should make starting easier, not make skipping feel shameful.

### P6 — Real tasks over generic conversation

Every structured Scenario has a communicative goal, such as rescheduling an appointment or expressing disagreement in a meeting.

### P7 — Adaptive reuse is more important than content volume

The system should repeatedly create chances to retrieve and produce language the learner previously struggled with. Ten intelligently reused scenarios are more valuable than a thousand disconnected AI chats.

---

## 4. Core product loop

```text
Daily greeting / app open
        ↓
Daily Mission selected from learner state
        ↓
Scenario briefing (goal + role + optional target language)
        ↓
Voice roleplay — learner speaks multiple turns
        ↓
Roleplay outcome / task completion
        ↓
Post-session analysis
        ↓
Top 1–3 corrections + natural alternatives + strengths
        ↓
Targeted spoken retry
        ↓
Learning evidence + memory update
        ↓
Review queue / future scenario adaptation
        ↓
Progress updated
```

### Product invariant

**No “feedback dead end.”** A correction should eventually return to production: the learner must get another opportunity to say the improved language.

---

## 5. Information architecture

Recommended bottom navigation:

1. **Today** — daily greeting, Daily Mission, current focus, resume.
2. **Practice** — scenario browser and free speaking.
3. **Review** — adaptive review generated from learner memory.
4. **Progress** — actual learning progress, recurring errors, skills, speaking volume.

Profile/settings should be accessible from Today or top navigation rather than occupy a main tab.

---

## 6. Onboarding and placement

### 6.1 Goals

- reach first spoken interaction quickly;
- gather enough context to recommend useful practice;
- establish an initial learner model without pretending a 3-minute test is perfectly accurate.

### 6.2 Minimal onboarding questions

1. Native/explanation language — default Chinese for target segment.
2. Self-reported German level — A1/A2/B1/B2/C1/Unsure.
3. Main goal — Daily life / Work / Exam / Confidence / Other.
4. Speaking priority — “I want to speak more” should be the default emphasis.
5. Preferred daily learning window and notification permission.

### 6.3 Baseline speaking sample

Prompt the user to speak for 2–4 minutes with simple adaptive questions such as self-introduction, current learning goal, and one everyday topic. The result seeds but does not permanently lock:

- estimated overall CEFR band;
- speaking fluency band;
- obvious grammar error candidates;
- active vocabulary evidence;
- confidence/hesitation signals where reliable.

All estimates remain revisable as evidence grows.

---

## 7. Today experience and Daily Mission

### 7.1 Today screen

The first screen should answer one question: **What is the most useful small thing I can do today?**

Example:

```text
Guten Morgen 👋

Heute: 8 Minuten Sprechen

Recommended for you
“Small Talk after the weekend”
B1 · Work · 8 min

Why this?
You are working on longer answers, and last week you
needed help with “am Wochenende / letzte Woche”.

[Start speaking]

Quick review · 3 min
weil word order · 4 items
```

### 7.2 Daily Mission selection

Daily Mission can be:

- a new Scenario;
- a targeted retry Scenario;
- a short speaking drill;
- a review session followed by 2 minutes of speaking;
- resume of an incomplete session.

Selection inputs:

- active goal;
- weak high-priority skills;
- review items due;
- recent scenario repetition;
- available user time;
- recent speaking volume;
- novelty vs reinforcement balance.

### 7.3 Proactive greeting

At the user’s chosen time window, the app sends one personalized learning invitation. Default cadence is daily after explicit notification permission.

Good copy is concrete:

- “8 分钟：今天练一次给医生打电话。”
- “昨天你把 weil 语序说对了 2 次。今天再用一次？”
- “今天只练 5 分钟：和同事聊周末。”

Avoid guilt:

- no “You broke your streak”; 
- no “You failed today”;
- no escalating notification spam.

See `05-daily-engagement.md`.

---

## 8. Practice experience

### 8.1 Practice categories

Initial categories:

- Alltag / Daily life
- Arbeit / Work
- Wohnung / Housing
- Arzt & Gesundheit / Healthcare communication
- Telefon / Phone calls
- Behörde / Administration
- Social / Small talk and relationships
- Free conversation

Exam mode can be added after the core speaking loop is validated.

### 8.2 Launch Scenario wedge (B1 → B2)

The first catalog prioritizes ten high-frequency situations for Chinese-speaking adults living in Germany:

1. communicate with a landlord or Hausverwaltung;
2. visit a doctor and describe symptoms;
3. handle an appointment at Bürgeramt / Ausländerbehörde;
4. make or change an appointment by phone;
5. contribute in a work meeting;
6. handle a restaurant interaction, including a problem or request;
7. resolve a DHL / parcel-delivery issue;
8. explain a car problem and clarify a repair with a workshop;
9. communicate with a Kita or school;
10. handle a supermarket question, complaint, or checkout problem.

These are Scenario families, not single prompts. Each ships as a curated skeleton with a concrete communication objective, multiple learner turns, difficulty variants, feedback, and a spoken retry. The first vertical slice may implement a representative 5–8; public MVP should cover all ten.

### 8.3 Scenario card

Each card should show:

- scenario name;
- CEFR suitability;
- estimated time;
- role;
- communication objective;
- optional reason for recommendation.

### 8.4 Scenario briefing

Keep briefing under ~30 seconds. It should explain:

- where the learner is;
- who the AI is;
- what the learner needs to accomplish;
- optionally 2–3 useful expressions, depending on difficulty mode.

### 8.5 Speaking requirement

Structured Scenario completion requires a minimum number of meaningful spoken learner turns, configurable per Scenario, e.g. 4–8 turns.

The learner may use:

- push-to-talk for MVP stability; or
- streaming natural turn-taking if quality is sufficient.

Text input may exist for accessibility/support but should not count as equivalent speaking evidence.

### 8.6 Hints

Three-level hint ladder:

1. keyword;
2. sentence frame;
3. full model answer.

Using a hint is not “failure”; it becomes evidence for mastery calculation.

### 8.7 In-conversation correction

Default mode: Balanced.

- Minor grammar mistake, meaning clear → continue.
- Error relevant to current target skill → optionally natural recast, continue.
- Meaning unclear → clarification or recast.
- User explicitly selects Intensive mode → more immediate feedback allowed.

---

## 9. Post-speaking feedback

### 9.1 Feedback hierarchy

A session should not return an exhaustive red-ink transcript. Default output:

1. **What you successfully communicated** — task success.
2. **One strength** — evidence-based.
3. **Top 1–3 improvement points** — highest learning value.
4. **More natural German** — one or two useful upgrades.
5. **Retry** — immediately speak the improved form in context.

### 9.2 Feedback dimensions

- communicative task success;
- grammar patterns;
- active vocabulary;
- fluency;
- comprehensibility;
- pronunciation only where the speech signal supports a reliable conclusion;
- pragmatic/natural expression.

### 9.3 Avoid fake precision

User-facing feedback should use bands or descriptions when evidence is thin. Example: “mostly clear, but pauses increase in longer clauses” is preferable to “Fluency 76.3”. Hidden mastery models may use numeric scores.

### 9.4 Feedback acceptance

User can mark feedback as:

- Helpful;
- Not helpful;
- This was not an error.

This data is critical for evaluation and for preventing bad corrections from poisoning learner memory.

### 9.5 Pronunciation scope for launch

Pronunciation feedback is intentionally preliminary in MVP. Prefer a small number of reliable, actionable observations tied to evidence—for example, a sound contrast, word stress, final consonant, or a phrase that was difficult to understand. If the system cannot localize the issue confidently, give only comprehensibility-level guidance or omit pronunciation feedback. Do not infer a persistent pronunciation weakness from one utterance.

---

## 10. Review

### 10.1 Purpose

Review exists to move knowledge from recognition to recall to spontaneous production.

### 10.2 Review item types

- rebuild a corrected sentence;
- choose/correct a grammar form;
- recall a phrase from Chinese intent;
- complete a short spoken response;
- mini roleplay using one target item;
- listen and respond.

### 10.3 Production requirement

A vocabulary/grammar target should not become “mastered” solely through recognition. The system should seek later successful **spoken production** in a less scaffolded context.

### 10.4 Review-to-scenario bridge

If a learner reviews `sich interessieren für`, a later housing Scenario should deliberately create a natural opportunity to use it.

---

## 11. Progress

### 11.1 User-facing progress

Show meaningful trends:

- speaking minutes per week;
- completed speaking Scenarios;
- recurring error trends;
- active vocabulary growth;
- skill areas improving / needing attention;
- scenario competence by domain;
- estimated CEFR-related ability with uncertainty.

### 11.2 Example

```text
This month
Speaking: 94 min
Completed scenarios: 13

Improving
✓ subordinate-clause word order
✓ longer workplace answers

Still needs practice
→ Dativ after prepositions
→ telephone clarification phrases

Active expressions
+18 reliably produced
```

---

## 12. Learner memory requirements

Persistent Phase-1 memory categories:

1. LearnerProfile
2. SkillState
3. ErrorPattern + ErrorOccurrence
4. VocabularyState
5. LearningPreference
6. Session/Learning history

Memory updates must include provenance/evidence. One observed mistake is an occurrence, not automatically a persistent pattern.

Detailed design: `03-learner-memory.md`.

---

## 13. Adaptive planning requirements

The planner must be able to answer:

- What should this learner practice next?
- What previously weak language should be reused?
- Is a new challenge appropriate or is reinforcement more useful?
- How hard should the roleplay be?
- What support/hints should be available?

Recommended baseline allocation:

- 50% current goal / scenario relevance;
- 30% weak or due-for-review learning targets;
- 20% novelty and learner choice.

This is a starting heuristic, not a fixed algorithm.

---

## 14. AI Tutor behavior requirements

Tutor must:

- keep its speaking level appropriate for the learner;
- favor German during the Scenario while allowing Chinese explanation after or when requested;
- not dominate the conversation;
- ask follow-up questions that create learner speaking turns;
- maintain role consistency during structured Scenarios;
- not reveal target answers too early;
- separate roleplay from coaching unless clarification is necessary;
- output structured session analysis for downstream learning systems.

Detailed design: `02-ai-tutor-behavior.md`.

---

## 15. Functional requirements

### FR-01 Authentication
User can create account, sign in, sign out, and delete account.

### FR-02 Onboarding
User can set learning goal, approximate level, learning preferences, daily time window, and complete baseline speaking.

### FR-03 Scenario catalog
User can browse/filter recommended Scenarios.

### FR-04 Voice roleplay
User can conduct a multi-turn German speaking Scenario with AI voice responses.

### FR-05 Session state
System tracks objective, current roleplay state, learner turns, hints, and completion.

### FR-06 Feedback
System generates focused feedback after roleplay.

### FR-07 Retry
User receives at least one spoken retry/reuse task after feedback.

### FR-08 Learner memory
System stores evidence-backed skill/error/vocabulary changes.

### FR-09 Adaptive review
System creates and schedules ReviewItems from prior learning evidence.

### FR-10 Daily Mission
System selects one useful daily learning activity.

### FR-11 Proactive notification
With permission, system sends a daily learning invitation within the chosen time window.

### FR-12 Progress
User sees speaking/activity and learning trend summaries.

### FR-13 User correction
User can reject an AI-identified error and prevent/undo inappropriate memory updates where feasible.

### FR-14 Privacy controls
User can view and reset learner-memory categories and delete account/data.

### FR-15 Audio retention
Raw learner audio is deleted automatically on the next calendar day by default. The user can choose an available shorter or longer retention setting, including deletion after analysis where technically supported. Derived transcripts and learning evidence follow their own disclosed retention controls; changing audio retention does not silently delete learning progress.

---

## 16. Non-functional requirements

### Latency
- Spoken-turn response should feel conversational; target perceived response latency should be optimized continuously.
- If full realtime voice is not stable, favor a reliable push-to-talk interaction over a broken “natural conversation” promise.

### Reliability
- Session state must survive temporary app backgrounding/network interruption when possible.
- AI structured outputs must be validated before persistence.

### Cost
- Store transcripts/evidence once and run heavier post-session analysis asynchronously where UX permits.
- Use model routing and caching where appropriate without degrading feedback quality.
- Treat self-hosted/open-source models as infrastructure with compute and operations costs, not as economically free production capacity.

### Observability
Record:
- prompt/model version;
- scenario version;
- latency;
- tool/provider errors;
- AI evaluation outputs;
- learning-state mutations and provenance.

### Accessibility
Support readable transcripts, captions, adjustable playback, and optional text fallback, while preserving the distinction between typed and spoken learning evidence.

---

## 17. Notification requirements

- Daily reminders are opt-in and user-controlled.
- Default maximum: one proactive daily learning notification, plus necessary transactional notifications.
- Quiet hours required.
- If ignored repeatedly, reduce frequency or ask the user to adjust cadence instead of increasing pressure.
- Notification deep-links directly into the recommended Daily Mission.
- Daily Mission should generally be 5–10 minutes to minimize activation energy.

---

## 18. Monetization hypothesis

Initial model: subscription.

### Free
- limited speaking minutes/sessions;
- baseline scenarios;
- Daily Mission;
- limited recent feedback/review.

### Pro
- substantially more voice practice;
- full adaptive learner memory/history;
- detailed progress;
- richer Scenario catalog;
- advanced workplace/exam packs later.

Avoid coin-based minute accounting in the first version.

---

## 19. Success metrics

### North-star candidate

**Meaningful spoken German minutes per retained learner per week.**

A “meaningful” minute occurs inside a valid speaking exercise and excludes AI speech/listening-only time.

### Learning metrics

- repeated-error rate over time;
- successful unassisted production after review;
- active vocabulary production growth;
- scenario objective completion rate;
- hint dependency reduction;
- speaking turn length / hesitation trends, cautiously interpreted.

### Product metrics

- onboarding → first spoken turn conversion;
- first Scenario completion;
- D1/D7/D30 retention;
- Daily Mission start rate;
- notification → session conversion;
- sessions/week;
- speaking minutes/week;
- feedback helpfulness;
- session abandonment.

---

## 20. MVP acceptance criteria

MVP is not complete until a learner can:

1. onboard and give a baseline spoken sample;
2. receive a personalized Daily Mission;
3. enter a real-world Scenario;
4. speak at least several meaningful turns;
5. hear/see AI role responses;
6. complete a communication objective;
7. receive focused post-session feedback;
8. retry at least one weak expression verbally;
9. have evidence reflected in learner memory/review;
10. return later and receive a recommendation that uses prior learning state;
11. optionally receive a proactive daily learning reminder.

---

## 21. Explicitly out of scope for MVP

- broad personal memory unrelated to learning;
- email/calendar integrations;
- agentic external actions;
- social network/community;
- leaderboard;
- large avatar economy;
- dozens of languages;
- comprehensive A0 course;
- fully automatic high-stakes CEFR certification claims;
- deep formal exam simulation;
- complex graph database;
- child learning features.

---

## 22. Key risks

### R1: “AI chat novelty” without learning effect
Mitigation: Scenario objectives, learner model, repeat production, review, learning metrics.

### R2: Bad corrections
Mitigation: structured evaluation, confidence, user rejection, memory evidence thresholds, golden test set.

### R3: Voice latency frustrates users
Mitigation: measure turn latency; push-to-talk fallback; streaming architecture abstraction.

### R4: Daily reminders become annoying
Mitigation: user-chosen window, one high-quality mission, adaptive frequency, no guilt copy.

### R5: Personalization feels random
Mitigation: show “Why this?” and link recommendations to visible learning state.

### R6: Memory stores private irrelevant facts
Mitigation: learning-only memory policy and explicit schemas.

---

## 23. Definition of product quality

A user should be able to say after several weeks:

> “It makes me speak, it remembers what I keep getting wrong, it brings those things back at the right time, and I can feel myself becoming more capable in real German situations.”
