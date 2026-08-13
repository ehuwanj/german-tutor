import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import type { ApiConfig } from "../src/config.js";

const config: ApiConfig = {
  NODE_ENV: "test",
  HOST: "127.0.0.1",
  PORT: 8080,
  LOG_LEVEL: "silent",
  EXPOSE_OPENAPI: false,
};
const apps: ReturnType<typeof buildApp>[] = [];

afterEach(async () =>
  Promise.all(apps.splice(0).map(async (app) => app.close())),
);

describe("health endpoints", () => {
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
