import { AuthSession, type ResumeRoute } from "./auth-session";
import { sessionStorage } from "./session-storage";
import type { ScenarioVocabulary } from "./vocabulary-types";
import vocabularyPacks from "../../../content/scenario-vocabulary.v1.json";
import vocabularyCatalog from "../../../content/expressions/expressions.v1.json";
import type {
  Feedback,
  Mission,
  ProgressSummary,
  ReviewItem,
  ScenarioRecommendation,
  LearnerSettings,
} from "./types";

export interface LearningClient {
  getScenarioVocabulary(scenarioKey: string): Promise<ScenarioVocabulary>;
  getAccountProfile(): Promise<{
    email: string | null;
    firstName: string | null;
  }>;
  getAccountEmail(): Promise<string | null>;
  getFeedback(sessionId: string): Promise<Feedback>;
  getActiveSession?(): Promise<ActiveSession | null>;
  submitRecordedSpeech?(
    sessionId: string,
    transcript: string,
    speechMs: number,
  ): Promise<number>;
  restoreSession?(): Promise<ResumeRoute | null>;
  checkpoint?(route: ResumeRoute): Promise<void>;
  signOut?(): Promise<void>;
  signIn(input: { email: string; password: string }): Promise<void>;
  signUp(input: { email: string; password: string }): Promise<void>;
  getSettings?(): Promise<LearnerSettings | null>;
  onboard(input: {
    goal: string;
    cefr: string;
    learnerLanguage: string;
  }): Promise<void>;
  submitBaseline(speechSeconds: number): Promise<void>;
  getMission(): Promise<Mission>;
  getRecommendations(): Promise<ScenarioRecommendation[]>;
  createSession(scenarioKey: string): Promise<string>;
  abandonSession(sessionId: string): Promise<void>;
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
  submitRetry(
    sessionId: string,
    transcript: string,
    speechMs: number,
  ): Promise<boolean>;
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

export interface ActiveSession {
  id: string;
  scenarioKey: string;
  state: string;
  meaningfulSpokenTurns: number;
}

const delay = async () => Promise.resolve();

export class FakeLearningClient implements LearningClient {
  async getScenarioVocabulary(
    scenarioKey: string,
  ): Promise<ScenarioVocabulary> {
    const keys = (vocabularyPacks as Record<string, string[]>)[scenarioKey];
    if (!keys) throw new Error("scenario_not_found");
    return {
      scenarioKey,
      scenarioVersion: 2,
      items: keys.map((key) => {
        const item = vocabularyCatalog.find((value) => value.key === key);
        if (!item) throw new Error("vocabulary_not_found");
        return { ...item, id: key, cefrLevel: item.cefrLevel ?? null };
      }),
    };
  }
  private email: string | null = null;
  async getAccountEmail() {
    return this.email;
  }
  async getAccountProfile() {
    return { email: this.email, firstName: null };
  }
  private completed = false;
  private spokenSeconds = 0;
  async signIn(_input: { email: string; password: string }) {
    this.email = _input.email;
    await delay();
  }
  async signUp(_input: { email: string; password: string }) {
    this.email = _input.email;
    await delay();
  }
  async getSettings(): Promise<LearnerSettings | null> {
    return null;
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
  async abandonSession(_sessionId: string) {
    void _sessionId;
    await delay();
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
    return this.getFeedback(_sessionId);
  }
  async getFeedback(_sessionId: string): Promise<Feedback> {
    void _sessionId;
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
  async getScenarioVocabulary(
    scenarioKey: string,
  ): Promise<ScenarioVocabulary> {
    const result = await this.request<ScenarioVocabulary>(
      `/v1/scenarios/${encodeURIComponent(scenarioKey)}/vocabulary`,
    );
    if (result.scenarioKey !== scenarioKey || !Array.isArray(result.items))
      throw new Error("invalid_vocabulary_response");
    return result;
  }
  private pendingRetry:
    { fingerprint: string; key: string; body: string } | undefined;
  async getAccountEmail(): Promise<string | null> {
    return (await this.getAccountProfile()).email;
  }
  async getAccountProfile() {
    const token = this.authSession
      ? await this.authSession.token()
      : this.token;
    const response = await fetch(`${this.supabase.url}/auth/v1/user`, {
      headers: {
        apikey: this.supabase.anonKey,
        authorization: `Bearer ${token}`,
      },
    });
    if (!response.ok) throw new ApiRequestError(response.status);
    const user = (await response.json()) as {
      email?: string;
      user_metadata?: Record<string, unknown> | null;
    };
    const firstName = [
      user.user_metadata?.first_name,
      user.user_metadata?.given_name,
    ].find(
      (value): value is string =>
        typeof value === "string" && value.trim().length > 0,
    );
    return { email: user.email ?? null, firstName: firstName?.trim() ?? null };
  }
  async getActiveSession(): Promise<ActiveSession | null> {
    if (!this.supabase.url || !this.supabase.anonKey) return null;
    const token = this.authSession
      ? await this.authSession.token()
      : this.token;
    // This read uses the learner JWT and the table's owner-only RLS policy.
    // All session transitions still go through the authenticated application API.
    const response = await fetch(
      `${this.supabase.url}/rest/v1/scenario_sessions?select=id&state=in.(roleplay_active,retry_active)&limit=1`,
      {
        headers: {
          apikey: this.supabase.anonKey,
          authorization: `Bearer ${token}`,
        },
      },
    );
    if (!response.ok) throw new ApiRequestError(response.status);
    const rows = (await response.json()) as Array<{ id: string }>;
    return rows[0]
      ? this.request<ActiveSession>(`/v1/scenario-sessions/${rows[0].id}`)
      : null;
  }
  private pendingStart:
    | { scenarioKey: string; key: string; id?: string; briefed?: boolean }
    | undefined;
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
    private readonly authSession?: AuthSession,
  ) {}
  async restoreSession() {
    return this.authSession?.restore() ?? null;
  }
  async checkpoint(route: ResumeRoute) {
    await this.authSession?.checkpoint(route);
  }
  async signOut() {
    await this.authSession?.signOut();
    this.token = "";
    this.pendingRetry = undefined;
    this.pendingStart = undefined;
  }
  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (this.authSession) this.token = await this.authSession.token();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      signal: init.signal ?? controller.signal,
      headers: {
        authorization: `Bearer ${this.token}`,
        ...(init.body === undefined
          ? {}
          : { "content-type": "application/json" }),
        ...(init.headers ?? {}),
      },
    }).finally(() => clearTimeout(timeout));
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
      refresh_token?: string;
      expires_in?: number;
      code?: string | number;
      error_code?: string;
      error_description?: string;
      msg?: string;
      id?: string;
      identities?: unknown[];
      user?: { id?: string; identities?: unknown[] };
    };
    if (!response.ok) {
      const code =
        body.error_code ??
        (typeof body.code === "string" ? body.code : undefined);
      const message = body.error_description ?? body.msg;
      // Older Auth versions report the duplicate as text rather than a code.
      throw new Error(
        code ??
          (message === "User already registered"
            ? "user_already_exists"
            : "auth_failed"),
      );
    }
    if (!body.access_token) {
      // The REST signup endpoint returns the user at the top level. With
      // confirmations enabled, an existing account can return HTTP 200 with
      // an empty identities array instead of an explicit duplicate error.
      const user = body.user ?? body;
      if (
        path === "/auth/v1/signup" &&
        user.id &&
        Array.isArray(user.identities)
      ) {
        throw new Error(
          user.identities.length === 0
            ? "email_exists"
            : "email_confirmation_required",
        );
      }
      throw new Error("auth_failed");
    }
    if (this.authSession) await this.authSession.accept(body);
    this.token = body.access_token;
  }
  async signIn(input: { email: string; password: string }) {
    await this.authenticate("/auth/v1/token?grant_type=password", input);
  }
  async signUp(input: { email: string; password: string }) {
    await this.authenticate("/auth/v1/signup", input);
  }
  async getSettings(): Promise<LearnerSettings | null> {
    try {
      return await this.request<LearnerSettings>("/v1/settings");
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 404) return null;
      throw error;
    }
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
    const active = await this.getActiveSession();
    if (active?.state === "roleplay_active") {
      value.targetKey = active.scenarioKey;
      value.type = "resume";
      value.selectionRule = "resume_incomplete";
    }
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
    if (this.pendingStart?.scenarioKey !== scenarioKey)
      this.pendingStart = { scenarioKey, key: `session-${Date.now()}` };
    const pending = this.pendingStart;
    if (!pending.id) {
      const value = await this.request<{ id: string }>(
        "/v1/scenario-sessions",
        {
          method: "POST",
          headers: { "idempotency-key": pending.key },
          body: JSON.stringify({ scenarioKey, difficultyMode: "standard" }),
        },
      );
      pending.id = value.id;
    }
    if (!pending.briefed) {
      await this.command(pending.id, "brief", `${pending.key}-brief`);
      pending.briefed = true;
    }
    await this.command(pending.id, "start_roleplay", `${pending.key}-start`);
    this.pendingStart = undefined;
    return pending.id;
  }
  async abandonSession(sessionId: string) {
    await this.command(sessionId, "abandon", `abandon-${sessionId}`);
  }
  private async command(
    sessionId: string,
    command: string,
    key = `${command}-${sessionId}-${Date.now()}`,
  ) {
    await this.request(
      `/v1/scenario-sessions/${sessionId}/commands/${command}`,
      {
        method: "POST",
        headers: {
          "idempotency-key": key,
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
    await this.submitRecordedSpeech(sessionId, transcript, speechMs);
    return "Danke. Erzählen Sie bitte weiter.";
  }
  async submitRecordedSpeech(
    sessionId: string,
    transcript: string,
    speechMs: number,
  ) {
    const result = await this.request<{ meaningfulSpokenTurns: number }>(
      `/v1/scenario-sessions/${sessionId}/utterances`,
      {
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
      },
    );
    return result.meaningfulSpokenTurns;
  }
  async completeRoleplay(_sessionId: string): Promise<Feedback> {
    for (const command of [
      "complete_roleplay",
      "begin_analysis",
      "publish_feedback",
    ])
      await this.command(_sessionId, command);
    const feedback = await this.getFeedback(_sessionId);
    await this.command(_sessionId, "begin_retry");
    return feedback;
  }
  async getFeedback(_sessionId: string): Promise<Feedback> {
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
    return feedback;
  }
  async submitRetry(_sessionId: string, _transcript: string, speechMs: number) {
    const fingerprint = JSON.stringify([_sessionId, _transcript, speechMs]);
    if (this.pendingRetry?.fingerprint !== fingerprint) {
      this.pendingRetry = {
        fingerprint,
        key: `retry-${_sessionId}-${Date.now()}`,
        body: JSON.stringify({
          utterance: {
            role: "learner",
            modality: "speech",
            transcript: _transcript,
            speechMs,
            isFinal: true,
            occurredAt: new Date().toISOString(),
            sourceTrust: "client_relayed",
          },
        }),
      };
    }
    const value = await this.request<{ producedTarget: boolean }>(
      `/v1/scenario-sessions/${_sessionId}/retry-attempts`,
      {
        method: "POST",
        headers: { "idempotency-key": this.pendingRetry.key },
        body: this.pendingRetry.body,
      },
    );
    if (value.producedTarget)
      await this.command(_sessionId, "complete", `complete-${_sessionId}`);
    this.pendingRetry = undefined;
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
        "",
        undefined,
        undefined,
        new AuthSession(
          {
            url: process.env.EXPO_PUBLIC_SUPABASE_URL ?? "",
            anonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "",
          },
          sessionStorage,
        ),
      )
    : new FakeLearningClient();
