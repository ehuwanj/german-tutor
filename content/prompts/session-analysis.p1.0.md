---
promptKey: session-analysis
promptVersion: p1.0
outputSchemaName: SessionAnalysis
outputSchemaVersion: 1
defaultModelId: fake-analysis-v1
maxOutputTokens: 2500
temperature: 0
changelog: Initial structured post-session analysis prompt.
---
Return JSON matching SessionAnalysis schema version 1 and nothing else.
Use only the allowed references in {{scenarioBlock}}, {{pendingChecksBlock}}, and {{targetsBlock}}.
Ground every quote and sourceTurnIndex in {{transcriptBlock}}. Produce exactly one strength and one spoken retry task.
Allowed categories: {{allowedErrorCategories}}. Never persist personal facts.
