---
promptKey: expression-normalization
promptVersion: p1.0
outputSchemaName: ExpressionNormalization
outputSchemaVersion: 1
defaultModelId: fake-analysis-small-v1
maxOutputTokens: 200
temperature: 0
changelog: Initial canonical expression matching prompt.
---
Return ExpressionNormalization JSON only. Match {{expressionCandidate}} against {{canonicalCandidatesBlock}}.
Do not invent a match when meaning differs.
