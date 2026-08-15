import type { Feedback, Mission, ProgressSummary, ReviewItem } from "./types";

export interface LearningClient {
  signIn(): Promise<void>;
  onboard(input: { goal: string; cefr: string }): Promise<void>;
  submitBaseline(speechSeconds: number): Promise<void>;
  getMission(): Promise<Mission>;
  createSession(scenarioKey: string): Promise<string>;
  initializeRealtime(
    sessionId: string,
    sdpOffer: string,
  ): Promise<{ callId: string; sdpAnswer: string }>;
  submitSpeech(
    sessionId: string,
    transcript: string,
    speechMs?: number,
  ): Promise<string>;
  completeRoleplay(sessionId: string): Promise<Feedback>;
  submitRetry(sessionId: string, transcript: string): Promise<boolean>;
  rateFeedback(
    id: string,
    rating: NonNullable<Feedback["items"][number]["rating"]>,
  ): Promise<void>;
  getReviews(): Promise<ReviewItem[]>;
  submitReview(
    id: string,
    outcome: "unassisted_success" | "hinted_success" | "failure",
    modality: "speech" | "text",
  ): Promise<void>;
  getProgress(): Promise<ProgressSummary>;
}

const delay = async () => Promise.resolve();

export class FakeLearningClient implements LearningClient {
  private completed = false;
  private spokenSeconds = 0;
  async signIn() {
    await delay();
  }
  async onboard(_input: { goal: string; cefr: string }) {
    void _input;
    await delay();
  }
  async submitBaseline(speechSeconds: number) {
    this.spokenSeconds += speechSeconds;
    await delay();
  }
  async getMission(): Promise<Mission> {
    await delay();
    return {
      id: "mission-1",
      title: "Wohnungsbesichtigung",
      estimatedMinutes: 8,
      reason: "Du übst alltagstaugliche Rückfragen und längere Antworten.",
      scenarioKey: "housing.apartment_viewing",
      // Matches content/scenarios/housing.apartment_viewing.v1.json. The fake must
      // agree with the authored Scenario, or Maestro passes while the real API
      // rejects complete_roleplay.
      minMeaningfulSpokenTurns: 5,
    };
  }
  async createSession(_scenarioKey: string) {
    void _scenarioKey;
    await delay();
    return "session-1";
  }
  async initializeRealtime(_sessionId: string, sdpOffer: string) {
    void _sessionId;
    await delay();
    return { callId: "fake-call", sdpAnswer: `fake-answer:${sdpOffer}` };
  }
  async submitSpeech(_sessionId: string, transcript: string, speechMs = 3000) {
    this.spokenSeconds += speechMs / 1000;
    await delay();
    return transcript.includes("Nebenkosten")
      ? "Ja. Die Nebenkosten sind in der Warmmiete enthalten. Wann möchten Sie einziehen?"
      : "Gern. Was möchten Sie über die Wohnung wissen?";
  }
  async completeRoleplay(_sessionId: string): Promise<Feedback> {
    void _sessionId;
    this.completed = true;
    await delay();
    return {
      taskSuccess: "full",
      strength: "Du hast Warmmiete und Einzugstermin erfolgreich geklärt.",
      items: [
        {
          id: "feedback-1",
          titleZh: "使用 sich interessieren für",
          explanationZh: "反身代词和介词一起使用。",
          originalDe: "Ich interessiere diese Wohnung.",
          correctedDe: "Ich interessiere mich für diese Wohnung.",
        },
      ],
      retryPrompt: "房东问你觉得房子怎么样。表达兴趣，并询问下一步。",
    };
  }
  async submitRetry(_sessionId: string, transcript: string) {
    await delay();
    return transcript.toLowerCase().includes("interessiere mich");
  }
  async rateFeedback(
    _id: string,
    _rating: NonNullable<Feedback["items"][number]["rating"]>,
  ) {
    void _id;
    void _rating;
    await delay();
  }
  async getReviews(): Promise<ReviewItem[]> {
    await delay();
    return this.completed
      ? [
          {
            id: "review-1",
            prompt:
              "Sag, dass du dich für die Wohnung interessierst, und frage nach dem nächsten Schritt.",
            answer:
              "Ich interessiere mich für die Wohnung. Was ist der nächste Schritt?",
            requiresSpeech: true,
          },
        ]
      : [];
  }
  async submitReview(
    _id: string,
    _outcome: "unassisted_success" | "hinted_success" | "failure",
    _modality: "speech" | "text",
  ) {
    void _id;
    void _outcome;
    void _modality;
    await delay();
  }
  async getProgress(): Promise<ProgressSummary> {
    await delay();
    return {
      meaningfulSpeakingSeconds: this.spokenSeconds,
      speakingDays: this.spokenSeconds > 0 ? 1 : 0,
      completedSessions: this.completed ? 1 : 0,
      improvingSkills: this.completed ? ["Rückfragen im Gespräch"] : [],
      focusAreas: this.completed ? ["Dativ nach Präpositionen"] : [],
      newlyProducedExpressions: this.completed ? 1 : 0,
      domainCompetence: this.completed
        ? [{ domain: "Wohnen", band: "developing" }]
        : [],
      cefrTrend: {
        band: "B1",
        direction: this.completed ? "improving" : "unknown",
      },
    };
  }
}

export class HttpLearningClient implements LearningClient {
  constructor(
    private readonly baseUrl: string,
    private token = "",
  ) {}
  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.token}`,
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) throw new Error(`api_${response.status}`);
    return response.json() as Promise<T>;
  }
  async signIn() {
    this.token = process.env.EXPO_PUBLIC_API_TOKEN ?? "";
    if (!this.token) throw new Error("missing_api_token");
  }
  async onboard(input: { goal: string; cefr: string }) {
    await this.request("/v1/onboarding", {
      method: "POST",
      headers: { "idempotency-key": `onboard-${Date.now()}` },
      body: JSON.stringify({
        explanationLanguage: "zh-CN",
        selfReportedCefr: input.cefr,
        goalKeys: [input.goal],
        correctionMode: "balanced",
        preferredSessionMinutes: 8,
        timezone: "Europe/Berlin",
        windowKind: "none",
      }),
    });
  }
  async submitBaseline(speechSeconds: number) {
    await this.request("/v1/baseline-sessions", {
      method: "POST",
      headers: { "idempotency-key": `baseline-${Date.now()}` },
      body: JSON.stringify({ speechSeconds }),
    });
  }
  async getMission(): Promise<Mission> {
    const value = await this.request<{
      id: string;
      estimatedMinutes: number;
      targetKey?: string;
      minMeaningfulSpokenTurns?: number;
    }>("/v1/daily-missions/today");
    return {
      id: value.id,
      title: "Wohnungsbesichtigung",
      estimatedMinutes: value.estimatedMinutes,
      reason: "Deine nächste passende Sprechaufgabe.",
      scenarioKey: value.targetKey ?? "housing.apartment_viewing",
      // TODO(step-8): DailyMissionResponse does not yet carry the Scenario's
      // speaking minimum. Falling back to 5 matches every authored Scenario, but
      // the API should supply it so a future Scenario with a different minimum
      // cannot silently desynchronise the finish gate.
      minMeaningfulSpokenTurns: value.minMeaningfulSpokenTurns ?? 5,
    };
  }
  async createSession(scenarioKey: string) {
    const value = await this.request<{ id: string }>("/v1/scenario-sessions", {
      method: "POST",
      headers: { "idempotency-key": `session-${Date.now()}` },
      body: JSON.stringify({ scenarioKey, difficultyMode: "standard" }),
    });
    await this.command(value.id, "brief");
    await this.command(value.id, "start_roleplay");
    return value.id;
  }
  private async command(sessionId: string, command: string) {
    await this.request(
      `/v1/scenario-sessions/${sessionId}/commands/${command}`,
      {
        method: "POST",
        headers: {
          "idempotency-key": `${command}-${sessionId}-${Date.now()}`,
        },
      },
    );
  }
  async initializeRealtime(sessionId: string, sdpOffer: string) {
    return this.request<{ callId: string; sdpAnswer: string }>(
      `/v1/scenario-sessions/${sessionId}/realtime-call`,
      {
        method: "POST",
        headers: { "idempotency-key": `realtime-${sessionId}-${Date.now()}` },
        body: JSON.stringify({ sdpOffer }),
      },
    );
  }
  async submitSpeech(sessionId: string, transcript: string, speechMs = 0) {
    await this.request(`/v1/scenario-sessions/${sessionId}/utterances`, {
      method: "POST",
      headers: { "idempotency-key": `turn-${Date.now()}` },
      body: JSON.stringify({
        role: "learner",
        modality: "speech",
        transcript,
        speechMs,
        isFinal: true,
        occurredAt: new Date().toISOString(),
        sourceTrust: "client_relayed",
      }),
    });
    return "Danke. Erzählen Sie bitte weiter.";
  }
  async completeRoleplay(_sessionId: string): Promise<Feedback> {
    for (const command of [
      "complete_roleplay",
      "begin_analysis",
      "publish_feedback",
      "begin_retry",
    ])
      await this.command(_sessionId, command);
    const value = await this.request<{
      taskSuccess: Feedback["taskSuccess"];
      strength: { titleZh: string };
      items: Array<{
        id: string;
        titleZh: string;
        explanationZh: string | null;
        originalDe: string | null;
        correctedDe: string | null;
      }>;
      retryTask: { promptZh: string };
    }>(`/v1/scenario-sessions/${_sessionId}/feedback`);
    return {
      taskSuccess: value.taskSuccess,
      strength: value.strength.titleZh,
      items: value.items.map((item) => ({
        id: item.id,
        titleZh: item.titleZh,
        explanationZh: item.explanationZh ?? "",
        originalDe: item.originalDe ?? "",
        correctedDe: item.correctedDe ?? "",
      })),
      retryPrompt: value.retryTask.promptZh,
    };
  }
  async submitRetry(_sessionId: string, _transcript: string) {
    const value = await this.request<{ producedTarget: boolean }>(
      `/v1/scenario-sessions/${_sessionId}/retry-attempts`,
      {
        method: "POST",
        headers: { "idempotency-key": `retry-${_sessionId}-${Date.now()}` },
        body: JSON.stringify({
          utterance: {
            role: "learner",
            modality: "speech",
            transcript: _transcript,
            speechMs: 3000,
            isFinal: true,
            occurredAt: new Date().toISOString(),
            sourceTrust: "client_relayed",
          },
        }),
      },
    );
    if (value.producedTarget) await this.command(_sessionId, "complete");
    return value.producedTarget;
  }
  async rateFeedback(
    id: string,
    rating: NonNullable<Feedback["items"][number]["rating"]>,
  ) {
    await this.request(`/v1/feedback/${id}/rating`, {
      method: "POST",
      headers: { "idempotency-key": `rating-${id}-${rating}` },
      body: JSON.stringify({ rating }),
    });
  }
  async getReviews(): Promise<ReviewItem[]> {
    const value = await this.request<{
      items: Array<{
        id: string;
        payload: Record<string, unknown>;
        reviewType: string;
      }>;
    }>("/v1/review-items/due");
    return value.items.map((item) => ({
      id: item.id,
      prompt: String(item.payload.prompt ?? "Sprich die Antwort."),
      answer: String(item.payload.answer ?? ""),
      requiresSpeech:
        item.reviewType.includes("spoken") ||
        item.reviewType === "mini_roleplay",
    }));
  }
  async submitReview(
    id: string,
    outcome: "unassisted_success" | "hinted_success" | "failure",
    modality: "speech" | "text",
  ) {
    await this.request(`/v1/review-items/${id}/attempts`, {
      method: "POST",
      headers: { "idempotency-key": `review-${id}-${Date.now()}` },
      body: JSON.stringify({
        outcome,
        hintLevelUsed: outcome === "hinted_success" ? 1 : 0,
        modality,
      }),
    });
  }
  async getProgress(): Promise<ProgressSummary> {
    const value = await this.request<{
      meaningfulSpeakingSeconds: number;
      speakingDays: number;
      completedSessions: number;
      improvingSkills: Array<{ nameZh: string }>;
      focusAreas: Array<{ nameZh: string }>;
      newlyProducedExpressions: number;
      domainCompetence: Array<{ domain: string; band: string }>;
      estimatedCefrTrend?: { band: string; direction: string };
    }>("/v1/progress/summary");
    return {
      meaningfulSpeakingSeconds: value.meaningfulSpeakingSeconds,
      speakingDays: value.speakingDays,
      completedSessions: value.completedSessions,
      improvingSkills: value.improvingSkills.map((x) => x.nameZh),
      focusAreas: value.focusAreas.map((x) => x.nameZh),
      newlyProducedExpressions: value.newlyProducedExpressions,
      domainCompetence: value.domainCompetence,
      ...(value.estimatedCefrTrend
        ? { cefrTrend: value.estimatedCefrTrend }
        : {}),
    };
  }
}

export const learningClient: LearningClient =
  process.env.EXPO_PUBLIC_USE_HTTP_API === "true"
    ? new HttpLearningClient(
        process.env.EXPO_PUBLIC_API_URL ?? "http://127.0.0.1:8080",
      )
    : new FakeLearningClient();
