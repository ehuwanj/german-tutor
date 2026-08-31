import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

// Deliberately outside the normal unit-test tree; see vitest.cloud.config.ts.

const enabled = process.env.RUN_CLOUD_REST_INTEGRATION === "true";

if (enabled) {
  const envFile = resolve(
    process.cwd(),
    process.env.CLOUD_TEST_ENV_FILE ?? ".env.cloud",
  );
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}

const scenarioFixtures = [
  {
    scenarioKey: "housing.viewing_apartment",
    learnerLanguage: "zh-CN",
    goalKey: "housing",
    turns: [
      "Guten Tag, ich bin wegen der Wohnungsbesichtigung hier.",
      "Die Lage gefällt mir, weil die Wohnung sehr hell und ruhig ist.",
      "Wie hoch ist die Warmmiete und was ist in den Nebenkosten enthalten?",
      "Sind auch die Heizkosten enthalten, oder kommen sie noch dazu?",
      "Ab wann wäre die Wohnung verfügbar?",
      "Ich interessiere diese Wohnung und würde sie gern mieten.",
      "Welche Unterlagen brauchen Sie von mir?",
      "Wie wäre der nächste Schritt im Bewerbungsverfahren?",
    ],
    retry: "Ich interessiere mich für die Wohnung. Wie hoch ist die Warmmiete?",
  },
  {
    scenarioKey: "healthcare.pharmacy_medicine",
    learnerLanguage: "en-US",
    goalKey: "healthcare",
    turns: [
      "Guten Tag, ich brauche etwas gegen starke Halsschmerzen.",
      "Die Schmerzen habe ich seit drei Tage, besonders beim Schlucken.",
      "Ich habe kein Fieber und keine bekannten Allergien.",
      "Wie oft soll ich dieses Medikament einnehmen?",
      "Soll ich es vor oder nach dem Essen nehmen?",
      "Welche Nebenwirkungen können auftreten?",
      "Ab wann sollte ich damit zu einer Ärztin gehen?",
    ],
    retry:
      "Ich habe seit drei Tagen Halsschmerzen. Wie oft soll ich das Medikament einnehmen?",
  },
  {
    scenarioKey: "workplace.ask_clarification",
    learnerLanguage: "fr-FR",
    goalKey: "workplace",
    turns: [
      "Entschuldigung, ich möchte sicherstellen, dass ich die Aufgabe richtig verstehe.",
      "Welcher Teil hat heute die höchste Priorität?",
      "Bis wann genau ich soll das Ergebnis abgeben?",
      "Wer prüft den Entwurf, bevor ich ihn versende?",
      "Das heißt, ich erstelle zuerst den Entwurf und schicke ihn bis 15 Uhr zur Prüfung.",
      "Habe ich das so richtig zusammengefasst?",
    ],
    retry:
      "Wenn ich Sie richtig verstanden habe, sende ich den Entwurf bis 15 Uhr. Wer prüft ihn?",
  },
] as const;

type Session = { id: string; state: string; meaningfulSpokenTurns: number };
type AuthUser = { accessToken: string; id: string; email: string };

describe.skipIf(!enabled)(
  "staging REST learning integration (real DB + LLM)",
  () => {
    const apiBase = requiredUrl("API_BASE_URL");
    const supabaseUrl = requiredUrl("SUPABASE_URL");
    const anonKey = required("SUPABASE_ANON_KEY");
    const adminKey = required("SUPABASE_SERVICE_ROLE_KEY");
    const runId = `rest-it-${new Date().toISOString().replace(/\D/gu, "")}-${randomUUID().slice(0, 8)}`;
    const password = `Cloud-${randomBytes(24).toString("base64url")}!`;
    const users = new Map<string, AuthUser>();
    const createdUserIds = new Set<string>();
    const sessionTokens = new Map<string, string>();
    const completedSessionIds: string[] = [];

    beforeAll(async () => {
      await publicGet("/health/live");
      await publicGet("/health/ready");
      for (const [index, fixture] of scenarioFixtures.entries()) {
        const user = await createUser(
          `integration.scenario.${index + 1}.${runId}@emate.ai`,
          password,
        );
        users.set(fixture.scenarioKey, user);
        await api("POST", "/v1/onboarding", user.accessToken, {
          learnerLanguage: fixture.learnerLanguage,
          selfReportedCefr: "B1",
          goalKeys: [fixture.goalKey],
          correctionMode: "balanced",
          preferredSessionMinutes: 10,
          timezone: "Europe/Berlin",
          windowKind: "none",
        });
        await api("POST", "/v1/baseline-sessions", user.accessToken, {
          speechSeconds: 120,
        });
      }
    }, 60_000);

    afterAll(async () => {
      const cleanup = await Promise.allSettled(
        [...createdUserIds].map((userId) =>
          admin(`/auth/v1/admin/users/${userId}`, "DELETE"),
        ),
      );
      const failures = cleanup.filter(
        (result): result is PromiseRejectedResult =>
          result.status === "rejected",
      );
      if (failures.length > 0)
        throw new AggregateError(
          failures.map((failure) => failure.reason),
          `Failed to clean up ${failures.length} cloud integration user(s)`,
        );
    });

    test("the three integration scenarios exist in the authored catalog", () => {
      const authored = new Set(authoredScenarioKeys());
      for (const fixture of scenarioFixtures)
        expect(authored.has(fixture.scenarioKey)).toBe(true);
    });

    test.each(scenarioFixtures)(
      "$scenarioKey completes the REST learning loop through the configured real LLM",
      async ({ scenarioKey, turns, retry }) => {
        const user = users.get(scenarioKey)!;
        const session = await api<Session>(
          "POST",
          "/v1/scenario-sessions",
          user.accessToken,
          { scenarioKey, difficultyMode: "standard" },
        );
        sessionTokens.set(session.id, user.accessToken);
        await command(session.id, "brief");
        await command(session.id, "start_roleplay");

        for (const transcript of turns) {
          await api(
            "POST",
            `/v1/scenario-sessions/${session.id}/utterances`,
            user.accessToken,
            utterance(transcript),
          );
        }
        await api(
          "POST",
          `/v1/scenario-sessions/${session.id}/usage`,
          user.accessToken,
          {
            learnerAudioSeconds: turns.length * 2.8,
            tutorAudioSeconds: turns.length * 2.2,
            turnCount: turns.length,
          },
        );
        const roleplayComplete = await command(session.id, "complete_roleplay");
        expect(roleplayComplete.meaningfulSpokenTurns).toBeGreaterThanOrEqual(
          5,
        );
        await command(session.id, "begin_analysis");
        await command(session.id, "publish_feedback");

        const feedback = await waitForFeedback(session.id);
        expect(feedback.strength.quoteDe.length).toBeGreaterThan(0);
        expect(feedback.items.length).toBeGreaterThan(0);
        expect(feedback.items.length).toBeLessThanOrEqual(3);
        expect(feedback.retryTask.prompt.length).toBeGreaterThan(0);
        expect(turns).toContain(feedback.strength.quoteDe);
        expect(feedback.retryTask.prompt).not.toBe(
          "房东问你觉得这套房怎么样。用刚才的表达回答，并再问一个问题。",
        );

        await api(
          "POST",
          `/v1/feedback/${feedback.items[0]!.id}/rating`,
          user.accessToken,
          { rating: "helpful" },
        );
        await command(session.id, "begin_retry");
        await api(
          "POST",
          `/v1/scenario-sessions/${session.id}/retry-attempts`,
          user.accessToken,
          { utterance: utterance(retry) },
        );
        const completed = await command(session.id, "complete");
        expect(completed.state).toBe("completed");
        completedSessionIds.push(session.id);
      },
      180_000,
    );

    test("REST-only abandoned and technical-failure paths remain recoverable", async () => {
      const scenarioKey = scenarioFixtures[0].scenarioKey;
      const user = users.get(scenarioKey)!;
      const abandoned = await createAndStart(scenarioKey, "easy");
      await api(
        "POST",
        `/v1/scenario-sessions/${abandoned.id}/utterances`,
        user.accessToken,
        utterance("Ich brauche bitte ein Beispiel.", "text", 0),
      );
      expect((await command(abandoned.id, "abandon")).state).toBe("abandoned");

      const failed = await createAndStart(scenarioKey, "hard");
      expect((await command(failed.id, "fail_technical")).state).toBe(
        "failed_technical",
      );
    });

    test("adaptive REST reads reflect the completed scenario sessions", async () => {
      const user = users.get(scenarioFixtures[0].scenarioKey)!;
      const mission = await api<{ id: string }>(
        "GET",
        "/v1/daily-missions/today",
        user.accessToken,
      );
      const due = await api<{ items: Array<{ id: string }> }>(
        "GET",
        "/v1/review-items/due",
        user.accessToken,
      );
      if (due.items[0]) {
        await api(
          "POST",
          `/v1/review-items/${due.items[0].id}/attempts`,
          user.accessToken,
          {
            outcome: "unassisted_success",
            hintLevelUsed: 0,
            modality: "speech",
          },
        );
      }
      const progress = await api<{ completedSessions: number }>(
        "GET",
        "/v1/progress/summary",
        user.accessToken,
      );
      const entitlement = await api<{ tier: string }>(
        "GET",
        "/v1/entitlements",
        user.accessToken,
      );
      expect(mission.id).toBeTruthy();
      expect(progress.completedSessions).toBeGreaterThanOrEqual(1);
      expect(entitlement.tier).toMatch(/^(free|pro)$/u);
    });

    async function createAndStart(
      scenarioKey: string,
      difficultyMode: "easy" | "hard",
    ): Promise<Session> {
      const user = users.get(scenarioKey)!;
      const session = await api<Session>(
        "POST",
        "/v1/scenario-sessions",
        user.accessToken,
        { scenarioKey, difficultyMode },
      );
      sessionTokens.set(session.id, user.accessToken);
      await command(session.id, "brief");
      return command(session.id, "start_roleplay");
    }

    function command(sessionId: string, value: string): Promise<Session> {
      const token = sessionTokens.get(sessionId);
      if (!token) throw new Error(`No owner token for session ${sessionId}`);
      return api(
        "POST",
        `/v1/scenario-sessions/${sessionId}/commands/${value}`,
        token,
      );
    }

    async function waitForFeedback(sessionId: string): Promise<{
      strength: { quoteDe: string };
      items: Array<{ id: string }>;
      retryTask: { prompt: string };
    }> {
      const token = sessionTokens.get(sessionId);
      if (!token) throw new Error(`No owner token for session ${sessionId}`);
      return poll<{
        strength: { quoteDe: string };
        items: Array<{ id: string }>;
        retryTask: { prompt: string };
      }>(
        async () => {
          const response = await rawApi(
            "GET",
            `/v1/scenario-sessions/${sessionId}/feedback`,
            token,
          );
          return response.ok
            ? ((await response.json()) as {
                strength: { quoteDe: string };
                items: Array<{ id: string }>;
                retryTask: { prompt: string };
              })
            : undefined;
        },
        "feedback",
        120_000,
      );
    }

    async function createUser(
      email: string,
      secret: string,
    ): Promise<AuthUser> {
      const created = (await admin("/auth/v1/admin/users", "POST", {
        email,
        password: secret,
        email_confirm: true,
      })) as { id: string };
      createdUserIds.add(created.id);
      const response = await fetch(
        `${supabaseUrl}/auth/v1/token?grant_type=password`,
        {
          method: "POST",
          headers: authHeaders(anonKey),
          body: JSON.stringify({ email, password: secret }),
        },
      );
      const body = (await checkedJson(response)) as {
        access_token: string;
        user: { id: string };
      };
      return { accessToken: body.access_token, id: body.user.id, email };
    }

    async function api<T = unknown>(
      method: string,
      path: string,
      token: string,
      body?: unknown,
    ): Promise<T> {
      return checkedJson(await rawApi(method, path, token, body)) as Promise<T>;
    }

    function rawApi(
      method: string,
      path: string,
      token: string,
      body?: unknown,
    ) {
      return fetch(`${apiBase}${path}`, {
        method,
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
          ...(method === "POST"
            ? { "Idempotency-Key": `${runId}-${randomUUID()}` }
            : {}),
          ...(body === undefined
            ? method === "POST"
              ? { "Content-Length": "0" }
              : {}
            : {
                "Content-Type": "application/json",
              }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    }

    async function publicGet(path: string): Promise<void> {
      await checkedJson(await fetch(`${apiBase}${path}`));
    }

    async function admin(
      path: string,
      method: string,
      body?: unknown,
    ): Promise<unknown> {
      const response = await fetch(`${supabaseUrl}${path}`, {
        method,
        headers: authHeaders(adminKey),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return checkedJson(response);
    }
  },
);

function authoredScenarioKeys(): string[] {
  const rootCandidate = resolve(process.cwd(), "content", "scenarios");
  const directory = existsSync(rootCandidate)
    ? rootCandidate
    : resolve(process.cwd(), "..", "..", "content", "scenarios");
  const keys = readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .map(
      (name) =>
        JSON.parse(readFileSync(resolve(directory, name), "utf8"))
          .scenarioKey as string,
    );
  return keys.sort();
}

function utterance(transcript: string, modality = "speech", speechMs = 2_800) {
  return {
    role: "learner",
    modality,
    transcript,
    speechMs,
    asrConfidence: 0.97,
    isFinal: true,
    occurredAt: new Date().toISOString(),
    sourceTrust: "client_relayed",
  };
}

function authHeaders(key: string): Record<string, string> {
  return {
    apikey: key,
    ...(key.startsWith("sb_secret_") ? {} : { Authorization: `Bearer ${key}` }),
    "Content-Type": "application/json",
  };
}

async function checkedJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!response.ok)
    throw new Error(
      `${response.status} ${response.url}: ${text.slice(0, 2_000)}`,
    );
  return text ? JSON.parse(text) : undefined;
}

async function poll<T>(
  operation: () => Promise<T | undefined>,
  label: string,
  timeoutMs: number,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const value = await operation();
      if (value !== undefined) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 2_000));
  }
  throw new Error(`Timed out waiting for ${label}`, { cause: lastError });
}

function required(name: string): string {
  const value = process.env[name];
  if (!value && enabled) throw new Error(`${name} is required`);
  return value ?? "disabled";
}

function requiredUrl(name: string): string {
  return required(name).replace(/\/$/u, "");
}
