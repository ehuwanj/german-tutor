export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' | 'unknown';

export type CorrectionMode = 'light' | 'balanced' | 'intensive';
export type InputModality = 'speech' | 'text';

export interface LearnerProfile {
  userId: string;
  explanationLanguage: 'zh-CN' | 'de-DE' | 'en-US';
  selfReportedCefr: CefrLevel;
  estimatedCefr: CefrLevel;
  activeGoalKeys: string[];
  correctionMode: CorrectionMode;
  preferredSessionMinutes: number;
  dailyLearningWindow?: {
    timezone: string;
    localStart: string; // HH:mm
    localEnd: string;   // HH:mm
  };
}

export interface SkillDefinition {
  id: string;
  key: string;
  parentId?: string;
  category: 'grammar' | 'communication' | 'vocabulary' | 'pronunciation' | 'domain' | 'fluency';
  nameDe: string;
  nameZh: string;
  cefrMin?: CefrLevel;
  cefrMax?: CefrLevel;
}

export interface SkillState {
  userId: string;
  skillId: string;
  mastery: number; // 0..1 internal estimate
  estimateConfidence: number; // 0..1
  evidenceCount: number;
  trend: 'improving' | 'stable' | 'declining' | 'unknown';
  lastPracticedAt?: string;
  lastUnassistedSpokenSuccessAt?: string;
  nextReviewAt?: string;
}

export type VocabularyStage =
  | 'unknown'
  | 'recognized'
  | 'understood'
  | 'recalled'
  | 'produced'
  | 'reliable';

export interface VocabularyState {
  userId: string;
  vocabularyItemId: string;
  stage: VocabularyStage;
  seenCount: number;
  recallSuccessCount: number;
  spokenProductionSuccessCount: number;
  spokenProductionFailureCount: number;
  highestHintNeeded?: 0 | 1 | 2 | 3;
  lastSeenAt?: string;
  lastProducedAt?: string;
  nextReviewAt?: string;
}

export type ErrorPatternStatus = 'candidate' | 'active' | 'improving' | 'resolved';

export interface ErrorOccurrence {
  id: string;
  userId: string;
  scenarioSessionId: string;
  sourceMessageId?: string;
  skillId?: string;
  category: string;
  originalText: string;
  correctedText: string;
  confidence: number;
  disputed: boolean;
  createdAt: string;
}

export interface ErrorPattern {
  id: string;
  userId: string;
  normalizedKey: string;
  skillId?: string;
  status: ErrorPatternStatus;
  occurrenceCount: number;
  recentSuccessCount: number;
  priority: 'low' | 'medium' | 'high';
}

export interface ScenarioDefinition {
  id: string;
  version: number;
  titleDe: string;
  titleZh: string;
  domain: string;
  cefrMin: CefrLevel;
  cefrMax: CefrLevel;
  estimatedMinutes: number;
  learnerRole: string;
  tutorRole: string;
  setting: string;
  objectives: string[];
  successCriteria: string[];
  minMeaningfulSpokenTurns: number;
  targetSkillIds: string[];
  targetVocabularyItemIds: string[];
}

export type ScenarioSessionState =
  | 'created'
  | 'briefed'
  | 'roleplay_active'
  | 'roleplay_complete'
  | 'analysis_pending'
  | 'feedback_ready'
  | 'retry_active'
  | 'completed'
  | 'abandoned'
  | 'failed_technical';

export interface ScenarioSession {
  id: string;
  userId: string;
  scenarioDefinitionId: string;
  scenarioVersion: number;
  state: ScenarioSessionState;
  personalizedTargetSkillIds: string[];
  reviewItemIdsToWeaveIn: string[];
  meaningfulSpokenTurns: number;
  learnerSpeakingSeconds: number;
  startedAt?: string;
  completedAt?: string;
}

export type LearningEvidenceKind =
  | 'spoken_unassisted_success'
  | 'spoken_hinted_success'
  | 'spoken_error'
  | 'self_correction'
  | 'recognition_success'
  | 'task_success';

export interface LearningEvidence {
  id: string;
  userId: string;
  scenarioSessionId: string;
  skillId?: string;
  vocabularyItemId?: string;
  kind: LearningEvidenceKind;
  strength: number; // normalized evidence weight
  sourceMessageId?: string;
  confidence: number;
  createdAt: string;
}

export type DailyMissionType = 'scenario' | 'review' | 'micro_speaking' | 'resume';

export interface DailyMission {
  id: string;
  userId: string;
  localDate: string; // YYYY-MM-DD in learner timezone
  type: DailyMissionType;
  targetId: string;
  reason: string;
  estimatedMinutes: number;
  status: 'planned' | 'opened' | 'started' | 'completed' | 'dismissed';
}
