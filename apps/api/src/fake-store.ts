import { randomUUID } from "node:crypto";
import {
  applySessionCommand,
  classifyUtterance,
  type ScenarioSessionState,
} from "@ai-tutor/domain";
import {
  FakePedagogyAnalysisProvider,
  FakeRealtimeVoiceProvider,
  rawAnalysisFixture,
} from "@ai-tutor/application";
import type { RealtimeVoiceProvider } from "@ai-tutor/application";

export interface FakeSession {
  id: string;
  userId: string;
  scenarioKey: string;
  scenarioVersion: number;
  state: ScenarioSessionState;
  meaningfulSpokenTurns: number;
  learningRulesVersion: number;
  appliedCommandIds: string[];
  retryOutcomeRecorded: boolean;
  messages: Array<{ id: string; transcript: string }>;
  feedbackIds: string[];
}
export class FakeLifecycleStore {
  profiles = new Set<string>();
  profileSettings = new Map<
    string,
    {
      goal: string;
      cefr: string;
      learnerLanguage: string;
      hasBaseline: boolean;
    }
  >();
  sessions = new Map<string, FakeSession>();
  feedbackOwners = new Map<string, string>();
  reviews = new Map<string, string>();
  idempotency = new Map<
    string,
    { fingerprint: string; status: number; body: unknown }
  >();
  realtime: RealtimeVoiceProvider = new FakeRealtimeVoiceProvider();
  analysis = new FakePedagogyAnalysisProvider();
  async completeProfile(userId: string, _input: unknown): Promise<void> {
    const input = _input as {
      goalKeys: string[];
      selfReportedCefr: string;
      learnerLanguage: string;
    };
    this.profiles.add(userId);
    this.profileSettings.set(userId, {
      goal: input.goalKeys[0] ?? "daily_life",
      cefr: input.selfReportedCefr,
      learnerLanguage: input.learnerLanguage,
      hasBaseline: this.profileSettings.get(userId)?.hasBaseline ?? false,
    });
  }
  async getSettings(userId: string) {
    return this.profileSettings.get(userId) ?? null;
  }
  async markBaselineComplete(userId: string) {
    const settings = this.profileSettings.get(userId);
    if (settings) settings.hasBaseline = true;
  }
  async createSession(
    userId: string,
    scenarioKey: string,
  ): Promise<FakeSession> {
    const session: FakeSession = {
      id: randomUUID(),
      userId,
      scenarioKey,
      scenarioVersion: 1,
      state: "created",
      meaningfulSpokenTurns: 0,
      learningRulesVersion: 1,
      appliedCommandIds: [],
      retryOutcomeRecorded: false,
      messages: [],
      feedbackIds: [],
    };
    this.sessions.set(session.id, session);
    return session;
  }
  async requireSession(userId: string, id: string): Promise<FakeSession> {
    const value = this.sessions.get(id);
    if (!value || value.userId !== userId) throw new Error("not_found");
    return value;
  }
  async command(
    session: FakeSession,
    command: string,
    key: string,
  ): Promise<void> {
    const result = applySessionCommand(
      {
        state: session.state,
        meaningfulSpokenTurns: session.meaningfulSpokenTurns,
        minMeaningfulSpokenTurns: 1,
        requiredObjectivesMet: true,
        retryOutcomeRecorded: session.retryOutcomeRecorded,
        appliedCommandIds: session.appliedCommandIds,
      },
      {
        type: command as never,
        commandId: key,
        occurredAt: new Date().toISOString(),
      },
    );
    if (!result.ok) throw new Error(result.error.code);
    Object.assign(session, result.session);
  }
  async utterance(
    session: FakeSession,
    body: {
      modality: "speech" | "text";
      transcript: string;
      speechMs: number;
      overlappedTutorAudioMs?: number | undefined;
      asrConfidence?: number | undefined;
      sourceTrust: "client_relayed";
    },
  ): Promise<ReturnType<typeof classifyUtterance> & { messageId: string }> {
    const classified = classifyUtterance({
      role: "learner",
      modality: body.modality,
      transcript: body.transcript,
      speechMs: body.speechMs,
      sourceTrust: body.sourceTrust,
      ...(body.overlappedTutorAudioMs === undefined
        ? {}
        : { overlappedTutorAudioMs: body.overlappedTutorAudioMs }),
      ...(body.asrConfidence === undefined
        ? {}
        : { asrConfidence: body.asrConfidence }),
    });
    const messageId = randomUUID();
    session.messages.push({ id: messageId, transcript: body.transcript });
    if (classified.countsTowardTurnMinimum) session.meaningfulSpokenTurns += 1;
    return { ...classified, messageId };
  }
  async publishFeedback(
    session: FakeSession,
  ): Promise<ReturnType<typeof rawAnalysisFixture>> {
    const analysis = rawAnalysisFixture("success") as {
      feedbackItems: unknown[];
    };
    if (session.feedbackIds.length === 0) {
      session.feedbackIds = analysis.feedbackItems.map(() => randomUUID());
      for (const id of session.feedbackIds)
        this.feedbackOwners.set(id, session.userId);
    }
    return analysis;
  }
}
