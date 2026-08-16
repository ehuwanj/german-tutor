import type {
  NormalizedUtteranceContract,
  RetryAssessment,
  SessionAnalysis,
} from "@ai-tutor/contracts";

export interface Clock {
  now(): string;
}
export interface IdGenerator {
  nextId(): string;
}
export interface Transaction {
  commit(): Promise<void>;
  rollback(): Promise<void>;
}
export interface TransactionManager {
  run<T>(work: (transaction: Transaction) => Promise<T>): Promise<T>;
}

export interface OwnedRepository<T> {
  findById(userId: string, id: string): Promise<T | undefined>;
  save(userId: string, value: T, idempotencyKey: string): Promise<void>;
}
export interface RepositoryPorts {
  profiles: OwnedRepository<unknown>;
  scenarios: OwnedRepository<unknown>;
  sessions: OwnedRepository<unknown>;
  messages: OwnedRepository<unknown>;
  evidence: OwnedRepository<unknown>;
  errorOccurrences: OwnedRepository<unknown>;
  errorPatterns: OwnedRepository<unknown>;
  vocabulary: OwnedRepository<unknown>;
  skills: OwnedRepository<unknown>;
  feedback: OwnedRepository<unknown>;
  review: OwnedRepository<unknown>;
  missions: OwnedRepository<unknown>;
  usage: OwnedRepository<unknown>;
  audit: OwnedRepository<unknown>;
  learnerState: OwnedRepository<unknown>;
}

export interface TaskPort {
  enqueue(task: {
    name: string;
    payload: unknown;
    idempotencyKey: string;
    runAfter?: string;
  }): Promise<void>;
}
export interface StoragePort {
  createUploadUrl(input: {
    userId: string;
    objectKey: string;
    expiresInSeconds: number;
  }): Promise<string>;
  deleteObject(input: {
    userId: string;
    objectKey: string;
    idempotencyKey: string;
  }): Promise<void>;
}

export type ProviderErrorCode =
  | "invalid_request"
  | "rate_limited"
  | "unavailable"
  | "timeout"
  | "interrupted";
export class ProviderError extends Error {
  constructor(
    public readonly code: ProviderErrorCode,
    message: string,
    public readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export interface RealtimeCallInput {
  sessionId: string;
  sdpOffer: string;
  safeConfiguration: Record<string, unknown>;
}
export interface RealtimeCall {
  callId: string;
  sdpAnswer: string;
}
export interface RealtimeVoiceProvider {
  initializeCall(input: RealtimeCallInput): Promise<RealtimeCall>;
  normalizedEvents(callId: string): AsyncIterable<NormalizedUtteranceContract>;
  cancelResponse(callId: string): Promise<void>;
  closeCall(callId: string): Promise<void>;
}

export interface AnalysisInput {
  scenarioSessionId: string;
  analysisVersion: string;
  transcript: readonly NormalizedUtteranceContract[];
  /** The bounded, task-specific context supplied to the analysis prompt. */
  context?: AnalysisContext;
  repairInstruction?: string;
}
export interface AnalysisContext {
  scenarioBlock: string;
  pendingSemanticCheckKeys: readonly string[];
  allowedSkillKeys: readonly string[];
  allowedExpressionKeys: readonly string[];
  targetSummary: string;
}
export interface PedagogyAnalysisProvider {
  /**
   * Provider output before validation. The application owns the parse, grounding,
   * confidence, privacy, and policy stages (docs/14 §6), so an adapter must not
   * swallow a schema violation by throwing — a malformed body is data the pipeline
   * needs to see and quarantine.
   */
  analyzeSessionRaw(input: AnalysisInput): Promise<unknown>;
  /** Convenience wrapper that validates; throws on a schema violation. */
  analyzeSession(input: AnalysisInput): Promise<SessionAnalysis>;
  assessRetry(input: {
    scenarioSessionId: string;
    utterance: NormalizedUtteranceContract;
    retryTask?: {
      promptZh: string;
      expectedElementsDe: readonly string[];
    };
  }): Promise<RetryAssessment>;
}

export interface AnalysisQuarantinePort {
  save(input: {
    scenarioSessionId: string;
    analysisVersion: string;
    stage: string;
    reason: string;
    path: string;
    value: unknown;
  }): Promise<void>;
}

export interface ValidatedAnalysisCommitPort {
  commit(input: {
    scenarioSessionId: string;
    analysisVersion: string;
    analysis: SessionAnalysis;
  }): Promise<{ applied: boolean }>;
}

export interface ConversationModelProvider {
  complete(input: { prompt: string; maxOutputTokens: number }): Promise<string>;
}
export interface SpeechRecognitionProvider {
  transcribe(audio: Uint8Array): Promise<NormalizedUtteranceContract>;
}
export interface SpeechSynthesisProvider {
  synthesize(text: string): Promise<Uint8Array>;
}
export interface PushProvider {
  send(input: {
    token: string;
    title: string;
    body: string;
    deepLink: string;
  }): Promise<{ messageId: string }>;
}
