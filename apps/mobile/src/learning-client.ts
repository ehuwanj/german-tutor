import type {
  Feedback,
  Mission,
  ProgressSummary,
  ReviewItem,
  ScenarioRecommendation,
} from "./types";

export interface LearningClient {
  signIn(input: { email: string; password: string }): Promise<void>;
  signUp(input: { email: string; password: string }): Promise<void>;
  onboard(input: {
    goal: string;
    cefr: string;
    learnerLanguage: string;
  }): Promise<void>;
  submitBaseline(speechSeconds: number): Promise<void>;
  getMission(): Promise<Mission>;
  getRecommendations(): Promise<ScenarioRecommendation[]>;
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
  async signIn(_input: { email: string; password: string }) {
    void _input;
    await delay();
  }
  async signUp(_input: { email: string; password: string }) {
    void _input;
    await delay();
  }
  async onboard(_input: {
    goal: string;
    cefr: string;
    learnerLanguage: string;
  }) {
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
      scenarioKey: "housing.viewing_apartment",
      // Matches content/scenarios/housing.viewing_apartment.v1.json. The fake must
      // agree with the authored Scenario, or Maestro passes while the real API
      // rejects complete_roleplay.
      minMeaningfulSpokenTurns: 5,
      type: "scenario",
      status: "planned",
      selectionRule: "top_ranked_scenario",
      domain: "Wohnen",
      cefr: "B1",
    };
  }
  async getRecommendations(): Promise<ScenarioRecommendation[]> {
    await delay();
    return [
      {
        scenarioKey: "housing.viewing_apartment",
        title: "Wohnungsbesichtigung",
        domain: "Wohnen",
        estimatedMinutes: 8,
        cefrMin: "B1",
        cefrMax: "B2",
        whyThisTemplateKeys: ["current_goal", "longer_answers"],
      },
      {
        scenarioKey: "workplace.ask_clarification",
        title: "Im Meeting nachfragen",
        domain: "Arbeit",
        estimatedMinutes: 6,
        cefrMin: "B1",
        cefrMax: "B2",
        whyThisTemplateKeys: ["active_skill"],
      },
      {
        scenarioKey: "daily_life.appointment_by_phone",
        title: "Termin am Telefon",
        domain: "Alltag",
        estimatedMinutes: 7,
        cefrMin: "B1",
        cefrMax: "B2",
        whyThisTemplateKeys: ["novelty"],
      },
    ];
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
          title: "使用 sich interessieren für",
          explanation: "反身代词和介词一起使用。",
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
    private readonly feedbackPolling = {
      intervalMs: 1_000,
      timeoutMs: 120_000,
    },
    private readonly supabase = {
      url: process.env.EXPO_PUBLIC_SUPABASE_URL ?? "",
      anonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "",
    },
  ) {}
  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${this.token}`,
        ...(init.body === undefined
          ? {}
          : { "content-type": "application/json" }),
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) {
      let details: { code?: string; requestId?: string } = {};
      try {
        const body = (await response.json()) as {
          error?: { code?: string; requestId?: string };
        };
        details = body.error ?? {};
      } catch {
        // Some network gateways return an empty or non-JSON error response.
      }
      throw new ApiRequestError(
        response.status,
        details.code,
        details.requestId,
      );
    }
    if (response.status === 204) return undefined as T;
    return response.json() as Promise<T>;
  }
  private async authenticate(
    path: string,
    input: { email: string; password: string },
  ) {
    if (!this.supabase.url || !this.supabase.anonKey)
      throw new Error("missing_supabase_configuration");
    const response = await fetch(`${this.supabase.url}${path}`, {
      method: "POST",
      headers: {
        apikey: this.supabase.anonKey,
        authorization: `Bearer ${this.supabase.anonKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(input),
    });
    const body = (await response.json().catch(() => ({}))) as {
      access_token?: string;
      error_description?: string;
      msg?: string;
      user?: { id?: string };
    };
    if (!response.ok)
      throw new Error(body.error_description ?? body.msg ?? "auth_failed");
    if (!body.access_token) throw new Error("email_confirmation_required");
    this.token = body.access_token;
  }
  async signIn(input: { email: string; password: string }) {
    await this.authenticate("/auth/v1/token?grant_type=password", input);
  }
  async signUp(input: { email: string; password: string }) {
    await this.authenticate("/auth/v1/signup", input);
  }
  async onboard(input: {
    goal: string;
    cefr: string;
    learnerLanguage: string;
  }) {
    await this.request("/v1/onboarding", {
      method: "POST",
      headers: { "idempotency-key": `onboard-${Date.now()}` },
      body: JSON.stringify({
        learnerLanguage: input.learnerLanguage,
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
      minMeaningfulSpokenTurns: number;
      type: Mission["type"];
      status: Mission["status"];
      selectionRule: string;
      reasonTemplateKeys: string[];
    }>("/v1/daily-missions/today");
    const recommendations = await this.getRecommendations();
    const scenario = recommendations.find(
      (x) => x.scenarioKey === value.targetKey,
    );
    return {
      id: value.id,
      title: scenario?.title ?? "Deine heutige Sprechaufgabe",
      estimatedMinutes: value.estimatedMinutes,
      reason: missionReason(value.selectionRule),
      scenarioKey: value.targetKey ?? "housing.viewing_apartment",
      minMeaningfulSpokenTurns: value.minMeaningfulSpokenTurns,
      selectionRule: value.selectionRule,
      ...(value.type ? { type: value.type } : {}),
      ...(value.status ? { status: value.status } : {}),
      ...(scenario?.domain ? { domain: scenario.domain } : {}),
      ...(scenario?.cefrMin ? { cefr: scenario.cefrMin } : {}),
    };
  }
  async getRecommendations(): Promise<ScenarioRecommendation[]> {
    const value = await this.request<{ items: ScenarioRecommendation[] }>(
      "/v1/scenarios/recommendations",
    );
    return value.items;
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
    ])
      await this.command(_sessionId, command);
    const value = await this.waitForFeedback<{
      taskSuccess: Feedback["taskSuccess"];
      strength: { title: string };
      items: Array<{
        id: string;
        title: string;
        explanation: string | null;
        originalDe: string | null;
        correctedDe: string | null;
      }>;
      retryTask: { prompt: string };
    }>(`/v1/scenario-sessions/${_sessionId}/feedback`);
    const feedback: Feedback = {
      taskSuccess: value.taskSuccess,
      strength: value.strength.title,
      items: value.items.map((item) => ({
        id: item.id,
        title: item.title,
        explanation: item.explanation ?? "",
        originalDe: item.originalDe ?? "",
        correctedDe: item.correctedDe ?? "",
      })),
      retryPrompt: value.retryTask.prompt,
    };
    await this.command(_sessionId, "begin_retry");
    return feedback;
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
      improvingSkills: Array<{ name: string }>;
      focusAreas: Array<{ name: string }>;
      newlyProducedExpressions: number;
      domainCompetence: Array<{ domain: string; band: string }>;
      estimatedCefrTrend?: { band: string; direction: string };
    }>("/v1/progress/summary");
    return {
      meaningfulSpeakingSeconds: value.meaningfulSpeakingSeconds,
      speakingDays: value.speakingDays,
      completedSessions: value.completedSessions,
      improvingSkills: value.improvingSkills.map((x) => x.name),
      focusAreas: value.focusAreas.map((x) => x.name),
      newlyProducedExpressions: value.newlyProducedExpressions,
      domainCompetence: value.domainCompetence,
      ...(value.estimatedCefrTrend
        ? { cefrTrend: value.estimatedCefrTrend }
        : {}),
    };
  }

  private async waitForFeedback<T>(path: string): Promise<T> {
    const deadline = Date.now() + this.feedbackPolling.timeoutMs;
    while (true) {
      try {
        return await this.request<T>(path);
      } catch (error) {
        if (
          !(error instanceof ApiRequestError) ||
          error.status !== 500 ||
          Date.now() >= deadline
        )
          throw error;
        await new Promise((resolve) =>
          setTimeout(resolve, this.feedbackPolling.intervalMs),
        );
      }
    }
  }
}

class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
    readonly requestId?: string,
  ) {
    super(
      `api_${status}${code ? `_${code}` : ""}${requestId ? `_${requestId}` : ""}`,
    );
    this.name = "ApiRequestError";
  }
}

function missionReason(selectionRule: string) {
  const reasons: Record<string, string> = {
    resume_incomplete:
      "Du kannst genau dort weitermachen, wo du aufgehört hast.",
    long_inactivity_restart:
      "Ein kurzer, vertrauter Einstieg bringt dich wieder ins Sprechen.",
    short_inactivity_familiar:
      "Eine bekannte Situation macht den Wiedereinstieg leicht.",
    review_then_speak:
      "Ein fälliger Ausdruck wird direkt im Gespräch angewendet.",
    failed_retry_followup:
      "Du bekommst eine neue Chance, deinen letzten Fokus anzuwenden.",
    top_ranked_scenario: "Passt zu deinem aktuellen Ziel und deinem Lernstand.",
  };
  return reasons[selectionRule] ?? "Deine nächste passende Sprechaufgabe.";
}

export const learningClient: LearningClient =
  process.env.EXPO_PUBLIC_USE_HTTP_API === "true"
    ? new HttpLearningClient(
        process.env.EXPO_PUBLIC_API_URL ?? "http://127.0.0.1:8080",
      )
    : new FakeLearningClient();
