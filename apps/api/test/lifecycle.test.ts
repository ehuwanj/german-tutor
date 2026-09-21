import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { AuthenticationError, type AuthVerifier } from "../src/auth.js";
import type { ApiConfig } from "../src/config.js";
import { FakeLifecycleStore } from "../src/fake-store.js";
import { PHASE_D_ENDPOINTS } from "@ai-tutor/contracts";

const config: ApiConfig = {
  NODE_ENV: "test",
  HOST: "127.0.0.1",
  PORT: 8080,
  LOG_LEVEL: "silent",
  EXPOSE_OPENAPI: false,
  OPENAI_REALTIME_MAX_OUTPUT_TOKENS: 1024,
};
const userA = "00000000-0000-4000-8000-000000000061";
const userB = "00000000-0000-4000-8000-000000000062";
const auth: AuthVerifier = {
  verify: async (header) => {
    if (header === "Bearer a") return { userId: userA };
    if (header === "Bearer b") return { userId: userB };
    throw new AuthenticationError("Invalid or expired token");
  },
};
const apps: ReturnType<typeof buildApp>[] = [];
afterEach(async () => Promise.all(apps.splice(0).map((app) => app.close())));

function build() {
  const app = buildApp({
    config,
    authVerifier: auth,
    store: new FakeLifecycleStore(),
  });
  apps.push(app);
  return app;
}
function headers(token = "a", key?: string) {
  return {
    authorization: `Bearer ${token}`,
    ...(key ? { "idempotency-key": key } : {}),
  };
}

describe("fake-provider REST lifecycle", () => {
  it("rejects missing and expired tokens", async () => {
    const app = build();
    expect(
      (await app.inject({ method: "GET", url: "/v1/entitlements" })).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/v1/entitlements",
          headers: headers("expired"),
        })
      ).statusCode,
    ).toBe(401);
  });

  it("runs onboarding through the next recommendation", async () => {
    const app = build();
    const onboarding = await app.inject({
      method: "POST",
      url: "/v1/onboarding",
      headers: headers("a", "onboard-0001"),
      payload: {
        learnerLanguage: "zh-CN",
        selfReportedCefr: "B1",
        goalKeys: ["daily_life"],
        correctionMode: "balanced",
        preferredSessionMinutes: 8,
        timezone: "Europe/Berlin",
        windowKind: "none",
      },
    });
    expect(onboarding.statusCode).toBe(201);
    const settings = await app.inject({
      method: "GET",
      url: "/v1/settings",
      headers: headers(),
    });
    expect(settings.statusCode).toBe(200);
    expect(settings.json()).toMatchObject({
      goal: "daily_life",
      cefr: "B1",
      learnerLanguage: "zh-CN",
      hasBaseline: false,
    });
    const recommendations = await app.inject({
      method: "GET",
      url: "/v1/scenarios/recommendations",
      headers: headers(),
    });
    const scenarioKey = recommendations.json().items[0].scenarioKey;
    const created = await app.inject({
      method: "POST",
      url: "/v1/scenario-sessions",
      headers: headers("a", "session-0001"),
      payload: { scenarioKey, difficultyMode: "standard" },
    });
    const sessionId = created.json().id;
    for (const [command, key] of [
      ["brief", "command-brief"],
      ["start_roleplay", "command-start"],
    ])
      expect(
        (
          await app.inject({
            method: "POST",
            url: `/v1/scenario-sessions/${sessionId}/commands/${command}`,
            headers: headers("a", key),
          })
        ).statusCode,
      ).toBe(200);
    const realtime = await app.inject({
      method: "POST",
      url: `/v1/scenario-sessions/${sessionId}/realtime-call`,
      headers: headers("a", "realtime-001"),
      payload: { sdpOffer: "fake-offer" },
    });
    expect(realtime.json()).toMatchObject({
      voiceMode: "realtime",
      sdpAnswer: "fake-answer:fake-offer",
    });
    const utterance = await app.inject({
      method: "POST",
      url: `/v1/scenario-sessions/${sessionId}/utterances`,
      headers: headers("a", "utterance-01"),
      payload: {
        role: "learner",
        modality: "speech",
        transcript: "Ich interessiere mich für die Wohnung.",
        speechMs: 2500,
        asrConfidence: 0.95,
        isFinal: true,
        occurredAt: "2026-08-12T12:00:00.000Z",
        sourceTrust: "client_relayed",
      },
    });
    expect(utterance.json()).toMatchObject({
      countsTowardTurnMinimum: true,
      meaningfulSpokenTurns: 1,
    });
    for (const [command, key] of [
      ["complete_roleplay", "command-finish"],
      ["begin_analysis", "command-analysis"],
      ["publish_feedback", "command-feedback"],
      ["begin_retry", "command-retry"],
    ])
      expect(
        (
          await app.inject({
            method: "POST",
            url: `/v1/scenario-sessions/${sessionId}/commands/${command}`,
            headers: headers("a", key),
          })
        ).statusCode,
      ).toBe(200);
    const feedback = await app.inject({
      method: "GET",
      url: `/v1/scenario-sessions/${sessionId}/feedback`,
      headers: headers(),
    });
    expect(feedback.json().items.length).toBeGreaterThan(0);
    const retry = await app.inject({
      method: "POST",
      url: `/v1/scenario-sessions/${sessionId}/retry-attempts`,
      headers: headers("a", "retry-attempt"),
      payload: {
        utterance: {
          role: "learner",
          modality: "speech",
          transcript: "Ich interessiere mich für die Wohnung.",
          speechMs: 2200,
          isFinal: true,
          occurredAt: "2026-08-12T12:01:00.000Z",
          sourceTrust: "client_relayed",
        },
      },
    });
    expect(retry.json()).toMatchObject({ producedTarget: true });
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/v1/scenario-sessions/${sessionId}/commands/complete`,
          headers: headers("a", "command-complete"),
        })
      ).json(),
    ).toMatchObject({ state: "completed" });
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/v1/daily-missions/today",
          headers: headers(),
        })
      ).statusCode,
    ).toBe(200);
  });

  it("prevents foreign object access and replays a lost response", async () => {
    const app = build();
    const request = {
      method: "POST" as const,
      url: "/v1/scenario-sessions",
      headers: headers("a", "safe-replay"),
      payload: { scenarioKey: "housing.viewing_apartment" },
    };
    const first = await app.inject(request);
    const second = await app.inject(request);
    expect(second.body).toBe(first.body);
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/v1/scenario-sessions/${first.json().id}`,
          headers: headers("b"),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ ...request, payload: { scenarioKey: "different" } }))
        .statusCode,
    ).toBe(409);
  });

  it("exposes generated OpenAPI without secrets", async () => {
    const response = await build().inject({
      method: "GET",
      url: "/openapi.json",
    });
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain("SUPABASE");
    expect(response.json().paths["/v1/onboarding"]).toBeDefined();
  });

  it("registers every Phase D contract endpoint", async () => {
    const app = build();
    await app.ready();
    const routes = app.printRoutes({ commonPrefix: false });
    for (const [, path] of PHASE_D_ENDPOINTS) {
      const fragment = path.replaceAll(/\{([^}]+)\}/gu, ":$1");
      expect(routes, path).toContain(fragment.split("/").at(-1));
    }
  });
});
