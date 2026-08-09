---
promptKey: retry-assessment
promptVersion: p1.0
outputSchemaName: RetryAssessment
outputSchemaVersion: 1
defaultModelId: fake-analysis-small-v1
maxOutputTokens: 400
temperature: 0
changelog: Initial targeted spoken-retry assessment prompt.
---
Return RetryAssessment JSON only. Compare {{retryUtteranceBlock}} with {{expectedElementsBlock}} and {{retryTaskBlock}}.
Do not infer success from text input or unusable speech.
