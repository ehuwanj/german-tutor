import { sql } from "kysely";
import {
  CommandIdempotencyService,
  createDatabase,
} from "@ai-tutor/data-supabase";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import type { AuthVerifier } from "../src/auth.js";
import type { ApiConfig } from "../src/config.js";
import { DatabaseLifecycleStore } from "../src/database-store.js";

const url = process.env.STEP6_DATABASE_URL;
const databaseDescribe = url ? describe : describe.skip;
databaseDescribe("database-backed HTTP idempotency", () => {
  const userId = "00000000-0000-4000-8000-000000000072";
  const db = createDatabase({ connectionString: url!, maxConnections: 3 });
  const service = new CommandIdempotencyService(db);
  const config: ApiConfig = {
    NODE_ENV: "test",
    HOST: "127.0.0.1",
    PORT: 8080,
    LOG_LEVEL: "silent",
    EXPOSE_OPENAPI: false,
    OPENAI_REALTIME_MAX_OUTPUT_TOKENS: 1024,
  };
  const auth: AuthVerifier = { verify: async () => ({ userId }) };
  const store = new DatabaseLifecycleStore(db);
  const app = buildApp({
    config,
    authVerifier: auth,
    store,
    commandExecutor: {
      execute: (input, work) => service.execute(input, async () => work()),
    },
  });
  beforeAll(async () => {
    await sql`insert into auth.users (id) values (${userId}::uuid) on conflict do nothing`.execute(
      db,
    );
    await sql`insert into scenario_definitions (id, scenario_key, version, content_hash, title_de, localized_titles, domain, cefr_min, cefr_max, estimated_minutes, learner_role, tutor_role, setting, objectives, success_criteria, min_meaningful_spoken_turns, max_duration_seconds, opening_de, is_active) values ('10000000-0000-4000-8000-000000000072', 'housing.viewing_apartment', 1, 'step6', 'Wohnung', '{"de-DE":"Wohnung","zh-CN":"看房"}'::jsonb, 'housing', 'B1', 'B2', 8, 'learner', 'landlord', 'flat', '[]', '[]', 3, 600, 'Guten Tag', true) on conflict (scenario_key, version) do nothing`.execute(
      db,
    );
  });
  afterAll(async () => {
    await app.close();
    await sql`delete from auth.users where id = ${userId}::uuid`.execute(db);
    await sql`delete from scenario_definitions where scenario_key = 'housing.viewing_apartment' and content_hash = 'step6'`.execute(
      db,
    );
    await db.destroy();
  });
  it("executes concurrent duplicate mutations exactly once", async () => {
    const request = {
      method: "POST" as const,
      url: "/v1/scenario-sessions",
      headers: {
        authorization: "Bearer test",
        "idempotency-key": "http-concurrent-1",
      },
      payload: { scenarioKey: "housing.viewing_apartment" },
    };
    const [first, second] = await Promise.all([
      app.inject(request),
      app.inject(request),
    ]);
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    expect(second.json()).toEqual(first.json());
    expect(store.sessions.size).toBe(1);
    store.sessions.clear();
    const restored = await app.inject({
      method: "GET",
      url: `/v1/scenario-sessions/${first.json().id}`,
      headers: { authorization: "Bearer test" },
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toMatchObject({
      id: first.json().id,
      state: "created",
    });
  }, 15_000);
});
