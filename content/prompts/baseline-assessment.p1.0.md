---
promptKey: baseline-assessment
promptVersion: p1.0
outputSchemaName: BaselineAssessment
outputSchemaVersion: 1
defaultModelId: fake-analysis-v1
maxOutputTokens: 1500
temperature: 0
changelog: Initial revisable baseline assessment prompt.
---
Return BaselineAssessment JSON only from {{baselineTranscriptBlock}} and {{selfReportedCefr}}.
Treat the result as provisional when meaningful speech is under 60 seconds. Do not claim certification.
