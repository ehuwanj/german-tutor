/**
 * docs/13-learning-rules.md §6 — objective completion detection.
 *
 * Deterministic first. Lexical matchers run over finalized turns during roleplay;
 * semantic checks stay pending and may only be filled in by post-session
 * analysis. Analysis can never un-satisfy a deterministic result, nor invent a
 * check. This is what keeps "did the learner succeed?" reproducible instead of
 * asking the in-character roleplay model to grade.
 */

import type {
  MessageRole,
  ObjectiveCheck,
  ObjectiveMatcher,
} from "../types.js";

export interface CheckState {
  objectiveKey: string;
  checkKey: string;
  type: ObjectiveCheck["type"];
  matcher: ObjectiveMatcher;
  required: boolean;
  satisfied: boolean;
  satisfiedBy?: "deterministic" | "analysis";
  sourceMessageId?: string;
}

export interface EvaluatedTurn {
  role: MessageRole;
  transcript: string;
  messageId: string;
  /** Learner turns must be evidence eligible to satisfy a check (docs/13 §6.2). */
  evidenceEligible: boolean;
}

/**
 * Guards against a pathological authored pattern stalling a live session. Authored
 * content is trusted and reviewed, but a reviewer can still merge a backtracking
 * regex, and a roleplay turn is on the interactive path.
 */
const MAX_MATCH_INPUT_LENGTH = 2_000;

/** Authored patterns beyond this length are refused rather than analyzed. */
const MAX_PATTERN_LENGTH = 200;

/**
 * Nested quantifier — a quantified group whose body is itself quantified, such as
 * `(a+)+` or `(x*)*`. This is the classic catastrophic-backtracking shape:
 * `^(a+)+$` against 41 characters takes over a minute in V8, so an input-length
 * cap alone does not protect the interactive path.
 */
const NESTED_QUANTIFIER = /\((?:\?[:=!][^)]*|[^)]*)[+*}][^)]*\)\s*[+*{]/u;

/**
 * Conservative ReDoS screen. Deliberately errs toward refusing a legitimate
 * pattern rather than risking a hung roleplay turn: a refused pattern degrades one
 * objective check to "unmatched", while a hang breaks the whole session.
 *
 * This is the runtime backstop. The authoring-time content validator should reject
 * such a pattern before it ever merges.
 */
export function isRiskyRegexPattern(pattern: string): boolean {
  if (pattern.length > MAX_PATTERN_LENGTH) return true;
  return NESTED_QUANTIFIER.test(pattern);
}

export function evaluateTurnAgainstChecks(
  checks: readonly CheckState[],
  turn: EvaluatedTurn,
): CheckState[] {
  const haystack = normalizeForMatching(turn.transcript).slice(
    0,
    MAX_MATCH_INPUT_LENGTH,
  );

  return checks.map((check) => {
    if (check.satisfied) return check;
    if (check.matcher.kind === "semantic") return check;
    if (!roleCanSatisfy(check.type, turn)) return check;
    if (!matches(check.matcher, haystack)) return check;

    return {
      ...check,
      satisfied: true,
      satisfiedBy: "deterministic",
      sourceMessageId: turn.messageId,
    };
  });
}

function roleCanSatisfy(
  type: ObjectiveCheck["type"],
  turn: EvaluatedTurn,
): boolean {
  if (type === "learner_produced") {
    return turn.role === "learner" && turn.evidenceEligible;
  }
  if (type === "tutor_provided") return turn.role === "tutor";
  // `either`: a learner turn still has to be usable evidence.
  return turn.role === "tutor" || turn.evidenceEligible;
}

function matches(matcher: ObjectiveMatcher, haystack: string): boolean {
  const patterns = matcher.patterns ?? [];
  if (patterns.length === 0) return false;

  if (matcher.kind === "lexical_regex") {
    return patterns.some((pattern) => safeRegexTest(pattern, haystack));
  }

  const normalized = patterns.map((pattern) => normalizeForMatching(pattern));
  return matcher.kind === "lexical_all"
    ? normalized.every((pattern) => haystack.includes(pattern))
    : normalized.some((pattern) => haystack.includes(pattern));
}

/**
 * An invalid authored regex is a content defect, not a runtime failure: treat the
 * check as unmatched so the session continues and the content validator surfaces
 * it at authoring time.
 */
function safeRegexTest(pattern: string, haystack: string): boolean {
  if (isRiskyRegexPattern(pattern)) return false;
  try {
    return new RegExp(pattern, "iu").test(haystack);
  } catch {
    return false;
  }
}

/** Lowercase, strip diacritics, collapse whitespace. */
function normalizeForMatching(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

/**
 * Post-session analysis may fill pending semantic checks only. It cannot rename,
 * add, or reverse checks (docs/13 §6.4).
 */
export function applyAnalysisSatisfiedChecks(
  checks: readonly CheckState[],
  satisfiedCheckKeys: readonly string[],
): CheckState[] {
  const claimed = new Set(satisfiedCheckKeys);
  return checks.map((check) => {
    if (check.satisfied) return check;
    if (check.matcher.kind !== "semantic") return check;
    if (!claimed.has(check.checkKey)) return check;
    return { ...check, satisfied: true, satisfiedBy: "analysis" };
  });
}

/**
 * docs/13 §6.5. A required objective with no checks counts as unmet — an
 * objective the system cannot detect must never silently pass.
 */
export function objectivesMet(
  checks: readonly CheckState[],
  requiredObjectiveKeys: readonly string[],
): boolean {
  return requiredObjectiveKeys.every((objectiveKey) => {
    const forObjective = checks.filter(
      (check) => check.objectiveKey === objectiveKey,
    );
    if (forObjective.length === 0) return false;
    return forObjective.every((check) => check.satisfied);
  });
}

export function countMetObjectives(
  checks: readonly CheckState[],
  objectiveKeys: readonly string[],
): number {
  return objectiveKeys.filter((key) => objectivesMet(checks, [key])).length;
}
