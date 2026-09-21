import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import type { ApiConfig } from "../src/config.js";

const config: ApiConfig = {
  NODE_ENV: "test",
  HOST: "127.0.0.1",
  PORT: 8080,
  LOG_LEVEL: "silent",
  EXPOSE_OPENAPI: false,
  OPENAI_REALTIME_MAX_OUTPUT_TOKENS: 1024,
};
const apps: ReturnType<typeof buildApp>[] = [];

afterEach(async () =>
  Promise.all(apps.splice(0).map(async (app) => app.close())),
);

describe("health endpoints", () => {
  it("returns authenticated vocabulary in its authored practice order", async () => {
    const item = {
      id: "00000000-0000-4000-8000-000000000001",
      key: "vocab.test.1",
      lemma: "die Kaution",
      itemType: "word",
      cefrLevel: "B1",
      localizedGlosses: { "en-US": "deposit" },
    };
    const app = buildApp({
      config,
      authVerifier: {
        verify: async () => ({
          userId: "00000000-0000-4000-8000-000000000002",
        }),
      },
      scenarioVocabulary: async (key) => ({
        scenarioKey: key,
        scenarioVersion: 2,
        items: [item],
      }),
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/scenarios/housing.viewing_apartment/vocabulary",
      headers: { authorization: "Bearer learner" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      scenarioKey: "housing.viewing_apartment",
      scenarioVersion: 2,
      items: [item],
    });
  });
  it("reports liveness", async () => {
    const app = buildApp({ config });
    apps.push(app);
    const response = await app.inject({ method: "GET", url: "/health/live" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
  }, 15_000);

  it("reports dependency readiness failure", async () => {
    const app = buildApp({ config, readiness: () => false });
    apps.push(app);
    const response = await app.inject({ method: "GET", url: "/health/ready" });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: "not_ready" });
  }, 15_000);
});
