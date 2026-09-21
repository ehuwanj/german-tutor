export type AppRoute =
  | "welcome"
  | "auth"
  | "onboarding"
  | "baseline"
  | "today"
  | "practice"
  | "briefing"
  | "vocabulary"
  | "session"
  | "feedback"
  | "retry"
  | "review"
  | "progress"
  | "settings";

export interface LearnerSettings {
  goal: string;
  cefr: string;
  learnerLanguage: string;
  hasBaseline: boolean;
}

export interface Mission {
  id: string;
  title: string;
  estimatedMinutes: number;
  reason: string;
  scenarioKey: string;
  /**
   * The Scenario's `minMeaningfulSpokenTurns`. Supplied by the server so the UI's
   * finish gate cannot disagree with the state machine's (ADR 002, docs/13 §6.6).
   */
  minMeaningfulSpokenTurns: number;
  type?: "scenario" | "review" | "micro_speaking" | "resume";
  status?: "planned" | "opened" | "started" | "completed" | "dismissed";
  selectionRule?: string;
  domain?: string;
  cefr?: string;
}

export interface ScenarioRecommendation {
  scenarioKey: string;
  title: string;
  domain: string;
  estimatedMinutes: number;
  cefrMin: string;
  cefrMax: string;
  whyThisTemplateKeys: string[];
}

export interface FeedbackItem {
  id: string;
  title: string;
  explanation: string;
  originalDe: string;
  correctedDe: string;
  rating?: "helpful" | "not_helpful" | "not_an_error";
}

export interface Feedback {
  taskSuccess: "full" | "partial" | "not_achieved" | "unknown";
  strength: string;
  items: FeedbackItem[];
  retryPrompt: string;
}

export interface ReviewItem {
  id: string;
  prompt: string;
  answer: string;
  requiresSpeech: boolean;
}

export interface ProgressSummary {
  meaningfulSpeakingSeconds: number;
  speakingDays: number;
  completedSessions: number;
  improvingSkills: string[];
  focusAreas: string[];
  newlyProducedExpressions: number;
  domainCompetence: Array<{ domain: string; band: string }>;
  cefrTrend?: { band: string; direction: string };
}
