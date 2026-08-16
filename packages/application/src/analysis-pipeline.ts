import {
  SessionAnalysisSchema,
  type NormalizedUtteranceContract,
  type SessionAnalysis,
} from "@ai-tutor/contracts";
import { learningRulesV1 } from "@ai-tutor/domain";

export type QuarantineStage =
  "parse" | "referential" | "grounding" | "confidence" | "privacy" | "policy";

export interface QuarantinedAnalysisItem {
  stage: QuarantineStage;
  reason: string;
  path: string;
  value: unknown;
}

export interface AnalysisValidationContext {
  transcript: readonly NormalizedUtteranceContract[];
  allowedSkillKeys: ReadonlySet<string>;
  allowedExpressionKeys: ReadonlySet<string>;
  pendingSemanticCheckKeys: ReadonlySet<string>;
}

export type AnalysisValidationResult =
  | {
      accepted: true;
      analysis: SessionAnalysis;
      quarantined: QuarantinedAnalysisItem[];
    }
  | { accepted: false; quarantined: QuarantinedAnalysisItem[] };

const PRIVATE_PATTERNS = [
  /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30}\b/u,
  /\b(?:\d[ -]?){13,19}\b/u,
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/iu,
  /(?:\+\d{1,3}[\s-]?)?(?:\(?\d{2,5}\)?[\s/-]?){2,}\d{2,}/u,
  /\b(?:stra(?:ß|ss)e|str\.|weg|allee|platz)\s*\d+[a-z]?\b/iu,
  /\b\d{5}\s+[A-ZÄÖÜ][\p{L}-]+\b/u,
  /\b(?:ich|mein(?:e|er|em|en)?|frau|herr)\b[^.!?]{0,60}\b(?:krebs|diabetes|depression|hiv|schwanger)\b/iu,
  /\b(?:arbeitgeber|firma|unternehmen)\b[^.!?]{0,60}\b(?:vertraulich|geheim|nda)\b/iu,
] as const;

export function validateSessionAnalysis(
  raw: unknown,
  context: AnalysisValidationContext,
): AnalysisValidationResult {
  const quarantined: QuarantinedAnalysisItem[] = [];
  let candidate = raw;
  if (typeof raw === "string") {
    try {
      candidate = JSON.parse(raw);
    } catch {
      return reject("parse", "invalid_json", "$", raw);
    }
  }
  const parsed = SessionAnalysisSchema.safeParse(candidate);
  if (!parsed.success) return reject("parse", "schema_invalid", "$", candidate);
  const analysis = structuredClone(parsed.data);

  analysis.satisfiedSemanticChecks = analysis.satisfiedSemanticChecks.filter(
    (key) =>
      referenceAllowed(
        key,
        context.pendingSemanticCheckKeys,
        "satisfiedSemanticChecks",
        quarantined,
      ),
  );
  if (
    analysis.strength.skillKey !== null &&
    !context.allowedSkillKeys.has(analysis.strength.skillKey)
  ) {
    quarantined.push(
      item(
        "referential",
        "unknown_skill",
        "strength.skillKey",
        analysis.strength.skillKey,
      ),
    );
    analysis.strength.skillKey = null;
  }
  for (const [index, occurrence] of analysis.errorOccurrences.entries()) {
    if (
      occurrence.skillKey !== null &&
      !context.allowedSkillKeys.has(occurrence.skillKey)
    ) {
      quarantined.push(
        item(
          "referential",
          "unknown_skill",
          `errorOccurrences.${index}.skillKey`,
          occurrence.skillKey,
        ),
      );
      occurrence.skillKey = null;
    }
  }
  analysis.skillEvidence = analysis.skillEvidence.filter((evidence, index) =>
    referenceAllowed(
      evidence.skillKey,
      context.allowedSkillKeys,
      `skillEvidence.${index}.skillKey`,
      quarantined,
    ),
  );
  if (
    analysis.retryTask.targetSkillKey !== null &&
    !context.allowedSkillKeys.has(analysis.retryTask.targetSkillKey)
  ) {
    quarantined.push(
      item(
        "referential",
        "unknown_skill",
        "retryTask.targetSkillKey",
        analysis.retryTask.targetSkillKey,
      ),
    );
    analysis.retryTask.targetSkillKey = null;
  }
  if (
    analysis.retryTask.targetExpressionKey !== null &&
    !context.allowedExpressionKeys.has(analysis.retryTask.targetExpressionKey)
  ) {
    quarantined.push(
      item(
        "referential",
        "unknown_expression",
        "retryTask.targetExpressionKey",
        analysis.retryTask.targetExpressionKey,
      ),
    );
    analysis.retryTask.targetExpressionKey = null;
  }

  if (
    !grounded(
      analysis.strength.sourceTurnIndex,
      analysis.strength.quoteDe,
      context.transcript,
    )
  )
    return rejectWith(
      quarantined,
      "grounding",
      "ungrounded_strength",
      "strength",
      analysis.strength,
    );
  const occurrenceIndexMap = new Map<number, number>();
  analysis.errorOccurrences = analysis.errorOccurrences.filter(
    (occurrence, index) => {
      const valid = grounded(
        occurrence.sourceTurnIndex,
        occurrence.originalDe,
        context.transcript,
      );
      if (!valid)
        quarantined.push(
          item(
            "grounding",
            "ungrounded_occurrence",
            `errorOccurrences.${index}`,
            occurrence,
          ),
        );
      if (valid) occurrenceIndexMap.set(index, occurrenceIndexMap.size);
      return valid;
    },
  );
  analysis.expressionCandidates = analysis.expressionCandidates.filter(
    (expression, index) => {
      const valid = learnerTurn(expression.sourceTurnIndex, context.transcript);
      if (!valid)
        quarantined.push(
          item(
            "grounding",
            "ungrounded_expression",
            `expressionCandidates.${index}`,
            expression,
          ),
        );
      return valid;
    },
  );
  analysis.skillEvidence = analysis.skillEvidence.filter((evidence, index) => {
    const valid = learnerTurn(evidence.sourceTurnIndex, context.transcript);
    if (!valid)
      quarantined.push(
        item(
          "grounding",
          "invalid_evidence_turn",
          `skillEvidence.${index}`,
          evidence,
        ),
      );
    return valid;
  });

  analysis.errorOccurrences = analysis.errorOccurrences.map((occurrence) =>
    occurrence.confidence <
    learningRulesV1.mastery.spokenErrorMediumConfidenceFrom
      ? { ...occurrence, confidence: 0 }
      : occurrence,
  );
  analysis.feedbackItems = analysis.feedbackItems.filter((feedback, index) => {
    const keep =
      feedback.confidence >= learningRulesV1.feedback.suppressBelowConfidence;
    if (!keep)
      quarantined.push(
        item(
          "confidence",
          "feedback_below_floor",
          `feedbackItems.${index}`,
          feedback,
        ),
      );
    return keep;
  });
  analysis.feedbackItems = analysis.feedbackItems.flatMap((feedback, index) => {
    if (feedback.relatedOccurrenceIndex === null) return [feedback];
    const mapped = occurrenceIndexMap.get(feedback.relatedOccurrenceIndex);
    if (mapped === undefined) {
      quarantined.push(
        item(
          "grounding",
          "feedback_occurrence_missing",
          `feedbackItems.${index}.relatedOccurrenceIndex`,
          feedback.relatedOccurrenceIndex,
        ),
      );
      return [];
    }
    return [{ ...feedback, relatedOccurrenceIndex: mapped }];
  });

  const privateHit = findPrivateValue(analysis);
  if (privateHit)
    return rejectWith(
      quarantined,
      "privacy",
      "private_data",
      privateHit.path,
      privateHit.value,
    );
  const pronunciation = analysis.errorOccurrences.filter((entry) =>
    entry.category.startsWith("pronunciation."),
  );
  if (
    pronunciation.length > 1 ||
    (pronunciation.length > 0 && analysis.audioQualityObserved !== "ok")
  )
    return rejectWith(
      quarantined,
      "policy",
      "pronunciation_policy",
      "errorOccurrences",
      pronunciation,
    );
  if (analysis.feedbackItems.length === 0)
    return rejectWith(
      quarantined,
      "policy",
      "no_eligible_feedback",
      "feedbackItems",
      [],
    );
  if (
    analysis.retryTask.targetSkillKey === null &&
    analysis.retryTask.targetExpressionKey === null
  )
    return rejectWith(
      quarantined,
      "policy",
      "retry_has_no_target",
      "retryTask",
      analysis.retryTask,
    );
  return { accepted: true, analysis, quarantined };

  function reject(
    stage: QuarantineStage,
    reason: string,
    path: string,
    value: unknown,
  ): AnalysisValidationResult {
    return { accepted: false, quarantined: [item(stage, reason, path, value)] };
  }
}

function rejectWith(
  existing: QuarantinedAnalysisItem[],
  stage: QuarantineStage,
  reason: string,
  path: string,
  value: unknown,
): AnalysisValidationResult {
  return {
    accepted: false,
    quarantined: [...existing, item(stage, reason, path, value)],
  };
}
function item(
  stage: QuarantineStage,
  reason: string,
  path: string,
  value: unknown,
): QuarantinedAnalysisItem {
  return { stage, reason, path, value };
}
function referenceAllowed(
  key: string,
  allowed: ReadonlySet<string>,
  path: string,
  quarantine: QuarantinedAnalysisItem[],
): boolean {
  if (allowed.has(key)) return true;
  quarantine.push(item("referential", "unknown_reference", path, key));
  return false;
}
function normalized(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("de-DE")
    .replace(/[\p{P}\p{S}\s]+/gu, " ")
    .trim();
}
function learnerTurn(
  index: number,
  transcript: readonly NormalizedUtteranceContract[],
): boolean {
  return transcript[index]?.role === "learner";
}
function grounded(
  index: number,
  quote: string | undefined,
  transcript: readonly NormalizedUtteranceContract[],
): boolean {
  const turn = transcript[index];
  if (!turn || turn.role !== "learner") return false;
  if (!quote) return true;
  return normalized(turn.transcript).includes(normalized(quote));
}
function findPrivateValue(
  value: unknown,
  path = "$",
  seen = new Set<object>(),
): { path: string; value: string } | undefined {
  if (
    typeof value === "string" &&
    PRIVATE_PATTERNS.some((pattern) => pattern.test(value))
  )
    return { path, value };
  if (!value || typeof value !== "object" || seen.has(value)) return undefined;
  seen.add(value);
  for (const [key, nested] of Object.entries(value)) {
    const hit = findPrivateValue(nested, `${path}.${key}`, seen);
    if (hit) return hit;
  }
  return undefined;
}
