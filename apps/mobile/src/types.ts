export type AppRoute =
  | "welcome"
  | "onboarding"
  | "baseline"
  | "today"
  | "briefing"
  | "session"
  | "feedback"
  | "retry"
  | "review"
  | "progress";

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
}

export interface FeedbackItem {
  id: string;
  titleZh: string;
  explanationZh: string;
  originalDe: string;
  correctedDe: string;
  rating?: "helpful" | "not_helpful" | "not_an_error";
}

export interface Feedback {
  taskSuccess: "full" | "partial" | "not_achieved";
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
