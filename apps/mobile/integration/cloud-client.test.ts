import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { HttpLearningClient } from "../src/learning-client";

loadCloudEnvironment();

const enabled = process.env.RUN_MOBILE_CLOUD_INTEGRATION === "true";
const apiBase = process.env.API_BASE_URL ?? "";
const supabaseUrl = process.env.SUPABASE_URL ?? "";
const anonKey = process.env.SUPABASE_ANON_KEY ?? "";
const adminKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

describe.skipIf(!enabled)("mobile HTTP client against staging", () => {
  let userId = "";
  let accessToken = "";

  beforeAll(async () => {
    for (const [name, value] of Object.entries({
      API_BASE_URL: apiBase,
      SUPABASE_URL: supabaseUrl,
      SUPABASE_ANON_KEY: anonKey,
      SUPABASE_SERVICE_ROLE_KEY: adminKey,
    }))
      if (!value || /<|YOUR|PLACEHOLDER/u.test(value))
        throw new Error(`Missing cloud integration value: ${name}`);
    if (process.env.CONFIRM_CLOUD_WRITE !== "true")
      throw new Error("CONFIRM_CLOUD_WRITE=true is required");

    const password = `Mobile-${randomUUID()}-9!`;
    const email = `mobile.integration.${Date.now()}@emate.ai`;
    const created = (await admin("/auth/v1/admin/users", "POST", {
      email,
      password,
      email_confirm: true,
    })) as { id: string };
    userId = created.id;
    const signedIn = await fetch(
      `${supabaseUrl}/auth/v1/token?grant_type=password`,
      {
        method: "POST",
        headers: authHeaders(anonKey),
        body: JSON.stringify({ email, password }),
      },
    );
    accessToken = String(
      ((await checkedJson(signedIn)) as { access_token: string }).access_token,
    );
  });

  afterAll(async () => {
    if (userId) await admin(`/auth/v1/admin/users/${userId}`, "DELETE");
  });

  test("completes the mobile REST path through asynchronous feedback", async () => {
    const client = new HttpLearningClient(apiBase, accessToken);
    await client.onboard({
      goal: "daily_life",
      cefr: "B1",
      learnerLanguage: "zh-CN",
    });
    await client.submitBaseline(120);
    const mission = await client.getMission();
    expect(mission.scenarioKey).toBeTruthy();
    const sessionId = await client.createSession("housing.viewing_apartment");
    for (const transcript of [
      "Guten Tag, ich bin wegen der Wohnungsbesichtigung hier.",
      "Die Lage gefällt mir, weil die Wohnung sehr hell und ruhig ist.",
      "Wie hoch ist die Warmmiete und was ist in den Nebenkosten enthalten?",
      "Sind auch die Heizkosten enthalten, oder kommen sie noch dazu?",
      "Ab wann wäre die Wohnung verfügbar?",
      "Ich interessiere diese Wohnung und würde sie gern mieten.",
      "Welche Unterlagen brauchen Sie von mir?",
      "Wie wäre der nächste Schritt im Bewerbungsverfahren?",
    ])
      await client.submitSpeech(sessionId, transcript, 2_800);

    const feedback = await client.completeRoleplay(sessionId);
    expect(feedback.strength.length).toBeGreaterThan(0);
    expect(feedback.items.length).toBeGreaterThan(0);
    await expect(
      client.rateFeedback(feedback.items[0]!.id, "helpful"),
    ).resolves.toBeUndefined();
  });
});

function loadCloudEnvironment() {
  const candidates = [
    resolve(process.cwd(), ".env.cloud"),
    resolve(process.cwd(), "..", "..", ".env.cloud"),
  ];
  const path = candidates.find(existsSync);
  if (!path) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/u)) {
    const match = line.match(/^(?:export\s+)?([A-Z0-9_]+)=(.*)$/u);
    if (!match || process.env[match[1]!]) continue;
    process.env[match[1]!] = match[2]!.trim().replace(/^['"]|['"]$/gu, "");
  }
}

async function admin(path: string, method: string, body?: unknown) {
  return checkedJson(
    await fetch(`${supabaseUrl}${path}`, {
      method,
      headers: authHeaders(adminKey),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}

function authHeaders(key: string): Record<string, string> {
  return {
    apikey: key,
    ...(key.startsWith("sb_secret_") ? {} : { Authorization: `Bearer ${key}` }),
    "Content-Type": "application/json",
  };
}

async function checkedJson(response: Response): Promise<unknown> {
  const body = (await response.json()) as unknown;
  if (!response.ok)
    throw new Error(`Cloud request failed with status ${response.status}`);
  return body;
}
