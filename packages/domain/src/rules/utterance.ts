/**
 * docs/13-learning-rules.md §2 — meaningful spoken turn.
 *
 * This is the gate for Scenario completion, the north-star metric, and evidence
 * eligibility, so it is computed here from finalized utterance metadata and is
 * never asserted by the client or the provider. `sourceTrust` travels with the
 * result unchanged: the classifier says what the numbers mean, not how much they
 * can be trusted (docs/15 §4.4).
 */

import type {
  InputModality,
  MessageRole,
  UtteranceClass,
  UtteranceSourceTrust,
} from "../types.js";
import { learningRulesV1 } from "./config.js";

const rules = learningRulesV1.utterance;

export const ALL_UTTERANCE_CLASSES: readonly UtteranceClass[] = [
  "noise",
  "minimal",
  "meaningful",
  "substantive",
];

export interface ClassifierInput {
  role: MessageRole;
  modality: InputModality;
  transcript: string;
  /** Learner voice-activity duration, before overlap subtraction and capping. */
  speechMs: number;
  sourceTrust: UtteranceSourceTrust;
  /** Portion of `speechMs` that overlapped tutor playback; excluded from §2.1. */
  overlappedTutorAudioMs?: number;
  asrConfidence?: number;
  /** Retry attempts are classified normally but never extend the roleplay turn count. */
  isRetryAttempt?: boolean;
}

export interface ClassifiedUtterance {
  class: UtteranceClass;
  sourceTrust: UtteranceSourceTrust;
  contentTokens: number;
  /** `speechMs` minus tutor-audio overlap, floored at zero. */
  effectiveSpeechMs: number;
  /** `effectiveSpeechMs` after the 90 s per-utterance cap. */
  cappedSpeechMs: number;
  exceedsPerUtteranceCap: boolean;
  countsTowardTurnMinimum: boolean;
  countsTowardSpeakingTime: boolean;
  evidenceEligible: boolean;
  /** False for text; text may only produce `recognition_success` evidence. */
  allowsSpokenEvidence: boolean;
  isLongAnswerEvidence: boolean;
  /** ×0.5 for `minimal`, ×1 otherwise (docs/13 §2.2). */
  evidenceWeightFactor: number;
}

const PUNCTUATION = /[.,!?;:()"“”„«»…\-–—/]/gu;

/**
 * Transcript tokens after removing punctuation and standalone filler tokens.
 * A filler-shaped substring inside a longer word is left alone, so "Jacke" and
 * "Genauigkeit" still count.
 */
export function countContentTokens(transcript: string): number {
  return transcript
    .replace(PUNCTUATION, " ")
    .split(/\s+/u)
    .filter((token) => token.length > 0)
    .filter((token) => !rules.fillerOnlyTokens.includes(token.toLowerCase()))
    .length;
}

export function classifyUtterance(input: ClassifierInput): ClassifiedUtterance {
  const isLearnerSpeech =
    input.role === "learner" && input.modality === "speech";
  const contentTokens = countContentTokens(input.transcript);
  const effectiveSpeechMs = Math.max(
    0,
    input.speechMs - (input.overlappedTutorAudioMs ?? 0),
  );
  const cappedSpeechMs = Math.min(effectiveSpeechMs, rules.perUtteranceCapMs);

  const utteranceClass = classify(effectiveSpeechMs, contentTokens);
  const asrReliable =
    input.asrConfidence === undefined ||
    input.asrConfidence >= rules.unreliableAsrConfidenceBelow;

  const isCountableClass =
    utteranceClass === "meaningful" || utteranceClass === "substantive";
  const isNoise = utteranceClass === "noise";

  return {
    class: utteranceClass,
    sourceTrust: input.sourceTrust,
    contentTokens,
    effectiveSpeechMs,
    cappedSpeechMs,
    exceedsPerUtteranceCap: effectiveSpeechMs > rules.perUtteranceCapMs,
    countsTowardTurnMinimum:
      isLearnerSpeech && isCountableClass && input.isRetryAttempt !== true,
    countsTowardSpeakingTime: isLearnerSpeech && !isNoise,
    evidenceEligible: isLearnerSpeech && !isNoise && asrReliable,
    allowsSpokenEvidence: isLearnerSpeech,
    isLongAnswerEvidence: isLearnerSpeech && utteranceClass === "substantive",
    evidenceWeightFactor:
      utteranceClass === "minimal" ? rules.minimalEvidenceWeightFactor : 1,
  };
}

/**
 * Ordered evaluation, per docs/13 §2.2. Order matters: `minimal` is the
 * catch-all, which is what makes the four classes exhaustive and mutually
 * exclusive for every duration/token pair.
 */
function classify(speechMs: number, contentTokens: number): UtteranceClass {
  if (speechMs < rules.noiseMaxSpeechMs || contentTokens === 0) return "noise";
  if (
    speechMs >= rules.substantiveMinSpeechMs &&
    contentTokens >= rules.substantiveMinContentTokens
  ) {
    return "substantive";
  }
  if (
    speechMs >= rules.meaningfulMinSpeechMs &&
    contentTokens >= rules.meaningfulMinContentTokens
  ) {
    return "meaningful";
  }
  return "minimal";
}

/** docs/13 §2.4 — learner speaking seconds, tutor and text excluded. */
export function meaningfulSpeakingSeconds(
  utterances: readonly ClassifiedUtterance[],
): number {
  return (
    utterances
      .filter((utterance) => utterance.countsTowardSpeakingTime)
      .reduce((total, utterance) => total + utterance.cappedSpeechMs, 0) / 1000
  );
}

/** docs/13 §2.3 — repeated unusable input is an operational signal, not learner failure. */
export function exceedsNoiseQualityThreshold(noiseCount: number): boolean {
  return noiseCount > rules.noiseUtterancesBeforeQualitySignal;
}
