---
promptKey: retry-assessment
promptVersion: p1.1
outputSchemaName: RetryAssessment
outputSchemaVersion: 1
defaultModelId: fake-analysis-small-v1
maxOutputTokens: 400
temperature: 0
changelog: Define deterministic target matching and accept valid integrated corrections.
---
Return RetryAssessment JSON only.

Retry utterance: {{retryUtteranceBlock}}
Retry task: {{retryTaskBlock}}
Expected elements: {{expectedElementsBlock}}

The user input also contains `utterance` and `retryTask`. Assess only a finalized speech
utterance with usable speech duration. Text modality or unusable speech cannot pass.

Set `producedTarget` to true when the learner performs the retry task and uses at
least one of `retryTask.expectedElementsDe`, either literally or as a clear German
inflection or semantic paraphrase. Literal use of an expected element in a
grammatically integrated sentence is sufficient. Do not require the learner to
repeat the task prompt, use every expected element, or omit other valid sentences.

Set `matchedElements` to only the expected elements actually matched. Judge
`correctnessDe` for the target production: `correct` for correct German,
`minor_deviation` when the target is understandable with a small non-blocking
error, and `incorrect` when the target is absent or unusable. Do not reject a
target merely because surrounding text addresses additional feedback items.

Use `hintLevelUsed` 0 unless the input explicitly reports that a hint was used.
Keep feedback brief and in Chinese. Base confidence only on the supplied input.
