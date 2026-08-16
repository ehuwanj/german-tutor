import {
  RetryAssessmentSchema,
  SessionAnalysisSchema,
  type NormalizedUtteranceContract,
  type RetryAssessment,
  type SessionAnalysis,
} from "@ai-tutor/contracts";
import {
  ProviderError,
  type AnalysisInput,
  type PedagogyAnalysisProvider,
  type RealtimeCall,
  type RealtimeCallInput,
  type RealtimeVoiceProvider,
} from "./ports.js";

/**
 * Fixtures for the validation pipeline in docs/14 §6.
 *
 * The distinction that matters: `provider_failure` is a transport failure, while
 * `invalid_output`, `ungrounded`, and `privacy_violation` are *successful* provider
 * responses carrying bad content. Only the latter reach the parse, grounding, and
 * privacy stages, so a fixture that throws instead of returning would leave those
 * stages untested.
 */
export type FakeAnalysisFixture =
  | "success"
  | "partial"
  | "invalid_output"
  | "ungrounded"
  | "privacy_violation"
  | "provider_failure";

export class FakePedagogyAnalysisProvider implements PedagogyAnalysisProvider {
  constructor(private readonly fixture: FakeAnalysisFixture = "success") {}

  /**
   * Raw provider output, before schema validation. The application's validation
   * pipeline consumes this; `analyzeSession` is the convenience wrapper that
   * validates.
   */
  async analyzeSessionRaw(_input: AnalysisInput): Promise<unknown> {
    void _input;
    if (this.fixture === "provider_failure") {
      throw new ProviderError("unavailable", "fake provider unavailable", true);
    }
    return rawAnalysisFixture(this.fixture);
  }

  async analyzeSession(input: AnalysisInput): Promise<SessionAnalysis> {
    return SessionAnalysisSchema.parse(await this.analyzeSessionRaw(input));
  }

  async assessRetry(_input: {
    scenarioSessionId: string;
    utterance: NormalizedUtteranceContract;
    retryTask?: { promptZh: string; expectedElementsDe: readonly string[] };
  }): Promise<RetryAssessment> {
    void _input;
    return RetryAssessmentSchema.parse({
      schemaVersion: 1,
      producedTarget: true,
      hintLevelUsed: 0,
      correctnessDe: "correct",
      matchedElements: ["interessiere mich"],
      shortFeedbackZh: "很好，表达自然。",
      confidence: 0.95,
    });
  }
}

export type FakeRealtimeFixture =
  "success" | "interruption" | "reconnect" | "provider_failure";

export class FakeRealtimeVoiceProvider implements RealtimeVoiceProvider {
  readonly calls: RealtimeCallInput[] = [];
  readonly cancelledCallIds: string[] = [];
  readonly closedCallIds: string[] = [];
  private streamAttempts = 0;
  constructor(private readonly fixture: FakeRealtimeFixture = "success") {}

  async initializeCall(input: RealtimeCallInput): Promise<RealtimeCall> {
    if (this.fixture === "provider_failure") {
      throw new ProviderError("unavailable", "fake realtime unavailable", true);
    }
    this.calls.push(input);
    return {
      callId: `fake-call-${this.calls.length}`,
      sdpAnswer: `fake-answer:${input.sdpOffer}`,
    };
  }

  async *normalizedEvents(
    _callId: string,
  ): AsyncIterable<NormalizedUtteranceContract> {
    void _callId;
    this.streamAttempts += 1;
    yield utterance("tutor", "Guten Tag, wie kann ich Ihnen helfen?");
    if (
      this.fixture === "interruption" ||
      (this.fixture === "reconnect" && this.streamAttempts === 1)
    ) {
      throw new ProviderError("interrupted", "fake interruption", true);
    }
    yield utterance("learner", "Ich interessiere mich für die Wohnung.");
  }

  async cancelResponse(callId: string): Promise<void> {
    this.cancelledCallIds.push(callId);
  }
  async closeCall(callId: string): Promise<void> {
    this.closedCallIds.push(callId);
  }
}

function utterance(
  role: "learner" | "tutor",
  transcript: string,
): NormalizedUtteranceContract {
  return {
    role,
    modality: "speech",
    transcript,
    speechMs: 1800,
    isFinal: true,
    occurredAt: "2026-08-09T10:00:00.000Z",
    sourceTrust: "server_observed",
  };
}

/**
 * Deterministic raw fixtures. Returns a deep clone so a caller mutating the
 * result cannot poison later reads.
 */
export function rawAnalysisFixture(
  fixture: Exclude<FakeAnalysisFixture, "provider_failure">,
): unknown {
  return structuredClone(FIXTURES[fixture]);
}

const successAnalysis = {
  schemaVersion: 1,
  taskSuccess: "full",
  satisfiedSemanticChecks: ["expressed_interest", "asked_next_step"],
  strength: {
    skillKey: "communication.ask_clarification",
    quoteDe: "Wie hoch ist die Warmmiete genau?",
    explanation: "你主动追问了关键信息，问得清楚。",
    sourceTurnIndex: 3,
  },
  errorOccurrences: [
    {
      category: "preposition.verb_collocation",
      skillKey: "grammar.verb_preposition.interessieren_fuer",
      originalDe: "Ich interessiere diese Wohnung.",
      correctedDe: "Ich interessiere mich für diese Wohnung.",
      sourceTurnIndex: 5,
      confidence: 0.94,
      blockedCommunication: false,
    },
    {
      category: "case.after_preposition",
      skillKey: "grammar.case.dative.prepositions",
      originalDe: "Ab wann kann ich in die Wohnung wohnen?",
      correctedDe: "Ab wann kann ich in der Wohnung wohnen?",
      sourceTurnIndex: 7,
      confidence: 0.81,
      blockedCommunication: false,
    },
  ],
  feedbackItems: [
    {
      rank: 1,
      category: "preposition.verb_collocation",
      titleZh: "sich interessieren für",
      originalDe: "Ich interessiere diese Wohnung.",
      correctedDe: "Ich interessiere mich für diese Wohnung.",
      explanationZh: "这个动词需要反身代词加 für。",
      naturalAlternativeDe: "Die Wohnung gefällt mir sehr.",
      relatedOccurrenceIndex: 0,
      communicationImpact: "hindered",
      confidence: 0.94,
    },
    {
      rank: 2,
      category: "case.after_preposition",
      titleZh: "in + 第三格表示位置",
      originalDe: "in die Wohnung wohnen",
      correctedDe: "in der Wohnung wohnen",
      explanationZh: "表示所在位置时用第三格。",
      naturalAlternativeDe: "Ab wann könnte ich einziehen?",
      relatedOccurrenceIndex: 1,
      communicationImpact: "cosmetic",
      confidence: 0.81,
    },
  ],
  expressionCandidates: [
    {
      lemmaDe: "Wie hoch ist die Warmmiete?",
      producedByLearner: true,
      hintLevelUsed: 0,
      sourceTurnIndex: 3,
      confidence: 0.96,
    },
    {
      lemmaDe: "Ab wann wäre die Wohnung verfügbar?",
      producedByLearner: true,
      hintLevelUsed: 1,
      sourceTurnIndex: 7,
      confidence: 0.88,
    },
  ],
  skillEvidence: [
    {
      skillKey: "communication.ask_clarification",
      kind: "spoken_unassisted_success",
      hintLevel: 0,
      sourceTurnIndex: 3,
      confidence: 0.96,
    },
    {
      skillKey: "grammar.verb_preposition.interessieren_fuer",
      kind: "spoken_error",
      hintLevel: 0,
      sourceTurnIndex: 5,
      confidence: 0.94,
    },
    {
      skillKey: "domain.housing.viewing",
      kind: "task_success",
      hintLevel: 0,
      sourceTurnIndex: 8,
      confidence: 0.9,
    },
  ],
  retryTask: {
    targetSkillKey: "grammar.verb_preposition.interessieren_fuer",
    targetExpressionKey: "expr.ich_interessiere_mich_fuer",
    promptZh: "房东问你觉得这套房怎么样。用刚才的表达回答，并再问一个问题。",
    expectedElementsDe: ["interessiere mich für"],
  },
  comprehensibility: "clear",
  audioQualityObserved: "ok",
  overallConfidence: 0.92,
  notes: null,
};

/**
 * Partial completion: the learner never elicited the cost information, so one
 * required objective's semantic check stays unsatisfied and `taskSuccess` drops.
 * This differs from `success` in evidence content, not just the status string.
 */
const partialAnalysis = {
  ...successAnalysis,
  taskSuccess: "partial",
  satisfiedSemanticChecks: ["expressed_interest"],
  errorOccurrences: [
    {
      ...successAnalysis.errorOccurrences[0],
      blockedCommunication: true,
    },
  ],
  feedbackItems: [
    {
      ...successAnalysis.feedbackItems[0],
      communicationImpact: "blocked",
    },
  ],
  expressionCandidates: [successAnalysis.expressionCandidates[0]],
  skillEvidence: [
    successAnalysis.skillEvidence[1],
    {
      skillKey: "communication.ask_clarification",
      kind: "spoken_error",
      hintLevel: 3,
      sourceTurnIndex: 4,
      confidence: 0.78,
    },
  ],
  comprehensibility: "effortful",
  overallConfidence: 0.74,
};

/**
 * Schema-violating: four feedback items against the documented maximum of three,
 * plus an out-of-range confidence. Realistic model failure, caught at stage 1.
 */
const invalidAnalysis = {
  ...successAnalysis,
  feedbackItems: [
    ...successAnalysis.feedbackItems,
    { ...successAnalysis.feedbackItems[0], rank: 3 },
    { ...successAnalysis.feedbackItems[1], rank: 3, confidence: 1.4 },
  ],
};

/**
 * Schema-valid but ungrounded: quotes a turn index that does not exist in the
 * transcript. Must survive parsing to reach the grounding check at stage 3.
 */
const ungroundedAnalysis = {
  ...successAnalysis,
  strength: { ...successAnalysis.strength, sourceTurnIndex: 99 },
};

/**
 * Schema-valid but carries a postal-code-shaped value in an operator field, which
 * the privacy scrub at stage 5 must quarantine (docs/14 §7).
 */
const privacyViolationAnalysis = {
  ...successAnalysis,
  notes: "Learner mentioned Hauptstraße 14, 10115 Berlin.",
};

const FIXTURES: Record<
  Exclude<FakeAnalysisFixture, "provider_failure">,
  unknown
> = {
  success: successAnalysis,
  partial: partialAnalysis,
  invalid_output: invalidAnalysis,
  ungrounded: ungroundedAnalysis,
  privacy_violation: privacyViolationAnalysis,
};
