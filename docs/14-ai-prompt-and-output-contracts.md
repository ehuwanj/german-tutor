# AI Prompt & Structured Output Contracts v1

**Status:** decided baseline for the first vertical slice

## 0. Scope

`docs/02-ai-tutor-behavior.md` defines tutor behavior policy and lists output *field names*. That is not enough to build against. This document fixes the prompt inventory, the assembly format, the exact validated output schemas, versioning, and the quarantine rules that stop a model from writing directly into learner memory.

Two hard rules from `AGENTS.md` govern everything here:

1. Realtime conversation output **never** mutates persistent learner state. Only a separate, validated post-session analysis call can.
2. A model may vary persona wording, follow-ups, and difficulty. It may not redefine a Scenario's learning objective, invent skills, or invent error categories.

---

## 1. Prompt registry

Prompts are versioned files, never string literals in application code (decision backlog §11).

```text
content/prompts/
  realtime-roleplay.p1.0.md
  session-analysis.p1.0.md
  retry-assessment.p1.0.md
  baseline-assessment.p1.0.md
  expression-normalization.p1.0.md
```

- Version scheme `p{major}.{minor}`. Minor: wording changes that keep the output schema. Major: any output-schema change, any change that could shift evaluation scores materially.
- Each file carries YAML front matter: `promptKey`, `promptVersion`, `outputSchemaName`, `outputSchemaVersion`, `defaultModelId`, `maxOutputTokens`, `temperature`, `changelog`.
- A prompt version is immutable once merged. Editing means a new file.
- CI checks: front matter parses, `outputSchemaName` exists in `packages/contracts`, every placeholder in the body is supplied by the corresponding assembler, and no prompt file contains a secret-shaped string.
- Model identifiers are pinned snapshots. A floating alias is allowed as a benchmark input only, never in a deployed config (`docs/19-implementation-plan.md` §7 item 7).

Every provider call persists an `ai_executions` row: `promptKey`, `promptVersion`, `modelId`, `outputSchemaVersion`, `learningRulesVersion`, latency, token counts, status, `scenarioSessionId`, and an idempotency key. No prompt bodies, transcripts, or audio are stored in that row.

---

## 2. Context assembly

The Context Builder produces a `LearningContext` object; the assembler renders it into the prompt. Assembly is pure and snapshot-tested, so a prompt diff is reviewable.

```text
LearningContext {
  scenario: { scenarioKey, version, titleDe, domain, setting,
              learnerRole, tutorRole, objectives[], difficultyMode,
              openingDe, allowedHints, feedbackFocusHints[] }
  learner:  { learnerLanguage, estimatedCefr, preferredSessionMinutes,
              correctionMode }
  targets:  { targetSkills[]   (≤ 5: key, nameDe, band, masteryBand),
              targetExpressions[] (≤ 6: key, lemma, stage),
              dueReviewTargets[]  (≤ 3: key, kind, lastResult) }
  patterns: activePatterns[] (≤ 3: normalizedKey, category, exampleCorrectedForm)
  continuity: { lastScenarioKey?, sessionsThisWeek }
}
```

Hard caps, enforced in code:

- ≤ 5 target skills, ≤ 6 target expressions, ≤ 3 due review targets, ≤ 3 active patterns.
- No raw transcripts from previous sessions. Ever.
- No free-text learner notes, no personal facts, no goal text the learner typed verbatim.
- Total assembled context ≤ 2,000 tokens for realtime, ≤ 6,000 tokens for analysis (transcript excluded from that budget; see §8).
- Exceeding a cap truncates by the scoring order in `docs/13-learning-rules.md` §7.3 and §8, and logs `context_truncated`.

---

## 3. `realtime-roleplay` prompt

Purpose: drive the in-character voice conversation. Output is speech and transcript, not structured data.

### 3.1 Template

```markdown
You are role-playing a real German conversation to help a learner practice speaking.

## Your role
{{scenario.tutorRole}}
Setting: {{scenario.setting}}
The learner is: {{scenario.learnerRole}}

## Conversation rules
- Speak German only. Difficulty: {{difficultyDirective}}
- Stay in character. Never mention that you are an AI, a tutor, or a language exercise.
- Keep each turn to one conversational move plus at most one question.
- Speak less than the learner. Do not monologue. Maximum ~35 words per turn.
- Do not list corrections. Do not grade the learner. Do not switch to Chinese
  unless the learner explicitly asks for help or comprehension has clearly broken down.
- If the learner's meaning is unclear, ask a natural clarifying question in character.
- If a target pattern is wrong but the meaning is clear, you may recast it naturally
  once inside your reply, then continue the conversation.

## Scene goal (do not state these to the learner)
The learner is trying to: {{objectivesTextDe}}
Create natural openings for these, but never hand the learner the answer.
Do not read out, hint at, or paraphrase the objective list.

## Language the learner is practising (create natural opportunities, do not force)
Expressions: {{targetExpressionsDe}}
Weak points to give room for: {{feedbackFocusNamesDe}}

## Hints
If the learner asks for help, give only the requested level:
level 1 = one keyword; level 2 = a sentence frame with a gap; level 3 = one full
model sentence. Never jump straight to level 3 unless the learner asks twice.

## Opening
Begin with: {{scenario.openingDe}}
```

### 3.2 `difficultyDirective`

| Mode | Directive |
|---|---|
| `easy` | short sentences, high-frequency vocabulary, slow pace, explicit figures and dates, one question at a time |
| `standard` | natural B1 pace, one follow-up question per turn, occasional discourse markers |
| `hard` | natural B2 pace with fillers and paraphrase, less predictable follow-ups, one ambiguous detail requiring clarification, occasional topic shift |

### 3.3 Guardrails carried in the session configuration

The trusted realtime session configuration submitted by Cloud Run during unified WebRTC initialization contains only rendered instructions, voice ID, language `de-DE`, turn-detection settings, and `max_output_tokens`. It contains **no** email, auth user ID, or raw scenario-session UUID; use only an opaque application handle and a privacy-preserving safety identifier where supported (`docs/16-compliance-and-data-protection.md` §5). Application target duration is enforced by the normal client flow, not misrepresented as a provider session field.

---

## 4. `session-analysis` prompt

The only call permitted to propose learner-state changes. Runs after `roleplay_complete`, asynchronously via Cloud Tasks.

### 4.1 Instruction body (abridged)

```markdown
You are a German-teaching assessor. Analyse one completed practice conversation and
return JSON matching the SessionAnalysis schema. Return JSON only.

## Rules
- Judge only what the transcript supports. If the transcript is ambiguous or the
  ASR output is garbled, lower confidence or omit the item. Never guess.
- Report at most 5 error occurrences and at most 3 feedback items.
- `category` MUST be one of the allowed enum values. Never invent a category.
- `skillKey` MUST be one of the provided skill keys, or null.
- Make a pronunciation claim only if `audioQuality` is "ok" AND you can name the
  specific sound, word stress, or phrase. Otherwise use
  "pronunciation.comprehensibility" or omit.
- Correct German must NOT be reported as an error. Regional and colloquial but
  valid German is not an error. Neither is an incomplete sentence that is normal
  in speech.
- Exactly one strength, grounded in a quoted learner utterance.
- Exactly one retry task. It must require the learner to USE the language in a new
  context, never to repeat a sentence verbatim.
- Never include personal information from the conversation in any output field:
  no names, addresses, employers, health details, or numbers identifying a person.
  Replace with a neutral placeholder if a quote requires it.
- Explanations in {{learner.learnerLanguage}}; all German examples in German.

## Allowed error categories
{{errorCategoryEnum}}

## Scenario
{{scenarioBlock}}

## Objectives and their pending semantic checks
{{pendingChecksBlock}}

## Learner's current targets
{{targetsBlock}}

## Transcript
{{transcriptBlock}}
```

`transcriptBlock` lines are `[{index}] {speaker} ({class}, {speechMs}ms, asr={confidence}): {text}` where `class` is the §2 classification from `docs/13-learning-rules.md`. Giving the model the classification prevents it from grading noise as an error.

### 4.2 `SessionAnalysis` output schema

```ts
SessionAnalysis {
  schemaVersion: 1
  taskSuccess: 'full' | 'partial' | 'not_achieved'
  satisfiedSemanticChecks: string[]        // checkKeys only, from the pending list
  strength: {
    skillKey: string | null
    quoteDe: string                        // ≤ 160 chars, from the transcript
    explanation: string                    // learner's selected support language
    sourceTurnIndex: number
  }
  errorOccurrences: Array<{                // ≤ 5
    category: ErrorCategory                // closed enum, doc 15 §1
    skillKey: string | null
    originalDe: string
    correctedDe: string
    sourceTurnIndex: number
    confidence: number                     // 0..1
    blockedCommunication: boolean
    localizationConfidence?: number        // pronunciation categories only
  }>
  feedbackItems: Array<{                   // ≤ 3
    rank: 1 | 2 | 3
    category: ErrorCategory
    title: string
    originalDe: string | null
    correctedDe: string | null
    explanation: string                  // ≤ 240 chars
    naturalAlternativeDe: string | null
    relatedOccurrenceIndex: number | null  // index into errorOccurrences
    communicationImpact: 'blocked' | 'hindered' | 'cosmetic'
    confidence: number
  }>
  expressionCandidates: Array<{            // ≤ 5
    lemmaDe: string
    producedByLearner: boolean
    hintLevelUsed: 0 | 1 | 2 | 3
    sourceTurnIndex: number
    confidence: number
  }>
  skillEvidence: Array<{                   // ≤ 12
    skillKey: string
    kind: LearningEvidenceKind             // doc 15 §3.3 enum
    hintLevel: 0 | 1 | 2 | 3
    sourceTurnIndex: number
    confidence: number
  }>
  retryTask: {
    targetSkillKey: string | null
    targetExpressionKey: string | null
    prompt: string                       // situational instruction, not a sentence to repeat
    expectedElementsDe: string[]           // ≤ 3 matcher hints for retry assessment
  }
  comprehensibility: 'clear' | 'mostly_clear' | 'effortful' | 'often_unclear'
  audioQualityObserved: 'ok' | 'noisy' | 'unknown'
  overallConfidence: number
  notes: string | null                     // operator-facing only, never shown to the learner
}
```

The same Zod schema validates at runtime and generates the provider's structured-output schema and the OpenAPI component. One definition, three uses.

---

## 5. Other prompts

### 5.1 `retry-assessment`

Input: retry task, expected elements, learner's retry utterance and its classification.

```ts
RetryAssessment {
  schemaVersion: 1
  producedTarget: boolean
  hintLevelUsed: 0 | 1 | 2 | 3
  correctnessDe: 'correct' | 'minor_deviation' | 'incorrect'
  matchedElements: string[]
  shortFeedbackZh: string    // ≤ 120 chars
  confidence: number
}
```

`producedTarget && correctnessDe != 'incorrect' && hintLevelUsed == 0` maps to `spoken_unassisted_success`; with a hint, to `spoken_hinted_success` at that level; otherwise to `spoken_error`.

### 5.2 `baseline-assessment`

Fixed adaptive question script, 4 prompts, 2–4 minutes total: self-introduction; current learning goal and why; one everyday narrative in the past; one opinion or comparison. Question 4 is skipped if the learner produced under 60 s of speech in the first three.

```ts
BaselineAssessment {
  schemaVersion: 1
  estimatedCefr: 'A1'|'A2'|'B1'|'B2'|'C1'|'unknown'
  bandConfidence: number
  dimensionBands: {          // each 'needs_practice'|'developing'|'mostly_reliable'|'reliable'
    fluency: string; grammar: string; activeVocabulary: string;
    comprehensibility: string; pragmatics: string
  }
  observedErrorCandidates: Array<{ category: ErrorCategory; skillKey: string|null;
                                   originalDe: string; correctedDe: string; confidence: number }>
  producedExpressions: string[]
  speechSeconds: number
  evidenceSufficient: boolean
  confidence: number
}
```

`evidenceSufficient` is false below 60 s of meaningful speech. In that case seed skills from the self-reported CEFR at `c = 0.10` and mark the assessment provisional. `estimatedCefr` is never presented as a measured level (decision backlog §10).

### 5.3 `expression-normalization`

Maps a free-form expression candidate to a canonical `vocabulary_items.normalized_key`, or proposes a new one. Deterministic normalization (lowercase, trim, strip punctuation, collapse whitespace) runs first; the model is called only when no lexical match exists.

### 5.4 No model in these paths

Daily Mission selection, "Why this?" copy, review scheduling, mastery updates, and progress summaries are fully deterministic. No prompt exists for them, by design.

---

## 6. Validation and quarantine

Every structured output passes this pipeline before any write:

1. **Parse** — JSON parse plus Zod validation. Failure: one retry with the same input and a repair instruction; second failure records `structured_output_invalid` and the session goes to `analysis_failed`. The learner sees a "feedback unavailable, your speaking still counted" state; the session's speaking evidence is preserved.
2. **Referential check** — every `skillKey`, `targetExpressionKey`, and `satisfiedSemanticChecks` entry must exist in the supplied context. Unknown keys are dropped, not guessed, and logged.
3. **Grounding check** — `sourceTurnIndex` must reference a real learner turn (or tutor turn for `tutor_provided` checks), and `originalDe` must appear in that turn's transcript under normalized comparison. Ungrounded items are quarantined.
4. **Confidence floor** — occurrences below 0.50 are stored as evidence with weight 0 (doc 15 §3.3) and never create a pattern. Feedback items below 0.60 are suppressed.
5. **Privacy scrub** — reject any output field matching the deny patterns in §7. Quarantine the item; do not attempt automatic redaction of a field that was supposed to be clean.
6. **Policy check** — `feedbackItems` count ≤ 3, exactly one strength, exactly one retry task, at most one pronunciation claim per session, and no pronunciation claim when `audioQualityObserved != 'ok'`.
7. **Commit** — apply in one transaction with `learningRulesVersion`, `promptVersion`, `modelId`, `analysisVersion`, and provenance on every row (`docs/19-implementation-plan.md` Phase F).

Quarantined items are persisted to an `ai_output_quarantine` table with the reason, for evaluation review. They are never shown to the learner and never touch learner state.

`analysisVersion = "{promptVersion}:{outputSchemaVersion}:{learningRulesVersion}"`. Idempotency key for the analysis is `(scenarioSessionId, analysisVersion)`; a replay is a no-op.

---

## 7. Privacy deny patterns

Applied to every model output field before persistence, and to `notes` before any operator display:

- German/EU IBAN-shaped strings, credit-card-shaped digit runs, tax IDs, and passport/`Ausweis` number shapes;
- postal-address shapes (street plus house number, or a 5-digit postal code adjacent to a city name);
- email addresses and phone numbers;
- health condition terms paired with a personal pronoun or name in the same clause;
- employer names paired with confidentiality markers.

Reason: roleplay transcripts legitimately contain this material (a doctor scenario is *about* symptoms), but learner memory must not (`docs/09-privacy-and-trust.md` §3). The transcript may hold it under its own retention policy; a derived learner-state field may not.

A quoted `originalDe` that would violate this is replaced by the model with a neutral placeholder per the §4.1 instruction; if it still matches, the item is quarantined rather than shown.

---

## 8. Budgets, retries, and failure behavior

| Call | Model class | Max output tokens | Timeout | Retries |
|---|---|---|---|---|
| `realtime-roleplay` | realtime speech-to-speech | 1024 per turn (p1.1; includes audio headroom) | session-level | none; reconnect instead |
| `session-analysis` | strong structured-output text model | 2,500 | 60 s | 2, exponential backoff |
| `retry-assessment` | small fast model | 400 | 15 s | 1 |
| `baseline-assessment` | strong structured-output text model | 1,500 | 60 s | 2 |
| `expression-normalization` | small fast model | 200 | 10 s | 1 |

Transcript input to analysis is capped at 12,000 tokens; longer sessions are truncated to the last 12,000 tokens with the first 3 turns retained for scene context, and `transcript_truncated` is recorded.

Failure behavior, in every case: preserve the learner's speaking evidence and the session record, degrade the pedagogy layer. A missing analysis must never lose the fact that the learner spoke.

---

## 9. Change control

- A prompt minor bump requires the golden-set score not to regress (`docs/17-operations-and-content-workflow.md` §4).
- A prompt major bump or schema change requires re-running the full golden set, recording new baselines, and a migration note for stored `analysisVersion` values.
- Model swaps are benchmark-gated on the same golden set plus the German B1/B2 voice test set; a swap is a config change with a recorded pinned snapshot, never an implicit upgrade.
- Never edit a merged prompt file in place to "fix" production behavior; ship a new version so stored `promptVersion` values stay meaningful.
