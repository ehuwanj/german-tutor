export const observabilityPackage = "@ai-tutor/observability" as const;

const ALLOWED_FIELDS = new Set([
  "requestId",
  "eventName",
  "pseudonymousUserRef",
  "sessionId",
  "durationMs",
  "count",
  "errorCode",
  "promptVersion",
  "modelId",
  "schemaVersion",
  "learningRulesVersion",
  "inputTokens",
  "outputTokens",
  "audioInputSeconds",
  "audioOutputSeconds",
  "status",
]);

/** Allowlist serializer: unknown/PII/content fields are dropped, never redacted. */
export function safeTelemetry(
  input: Readonly<Record<string, unknown>>,
): Record<string, string | number | boolean | null> {
  const output: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!ALLOWED_FIELDS.has(key)) continue;
    if (
      value === null ||
      ["string", "number", "boolean"].includes(typeof value)
    )
      output[key] = value as string | number | boolean | null;
  }
  return output;
}

export function tutorLearnerRatio(
  learnerSeconds: number,
  tutorSeconds: number,
): number | null {
  return learnerSeconds > 0 ? tutorSeconds / learnerSeconds : null;
}
