import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { HttpLearningClient } from "../src/learning-client";
import { loadCloudTestEnvironment } from "../../../scripts/cloud-test-environment.mjs";

const cloud = loadCloudTestEnvironment();

const apiBase = cloud.API_BASE_URL!.replace(/\/$/u, "");
const supabaseUrl = cloud.SUPABASE_URL!.replace(/\/$/u, "");
const anonKey = cloud.SUPABASE_ANON_KEY!;
const adminKey = cloud.SUPABASE_SERVICE_ROLE_KEY!;

describe("mobile workflows against the running cloud API (no mocks)", () => {
  let userId = "";
  let client: HttpLearningClient;
  let email = "";
  let cloudStartedAt = "";

  beforeAll(async () => {
    for (const path of ["/health/live", "/health/ready"]) {
      const response = await fetch(`${apiBase}${path}`, {
        signal: AbortSignal.timeout(30_000),
      });
      expect(response.ok, `Cloud API ${path}`).toBe(true);
      // Use the server's clock: the workstation may be ahead of Cloud Run.
      cloudStartedAt = new Date(response.headers.get("date")!).toISOString();
    }
    const password = `Mobile-${randomUUID()}-9!`;
    email = `mobile.integration.${randomUUID()}@emate.ai`;
    const created = (await admin("/auth/v1/admin/users", "POST", {
      email,
      password,
      email_confirm: true,
    })) as { id: string };
    userId = created.id;
    client = new HttpLearningClient(apiBase, "", undefined, {
      url: supabaseUrl,
      anonKey,
    });
    await client.signIn({ email, password });
  });

  afterAll(async () => {
    if (userId) await admin(`/auth/v1/admin/users/${userId}`, "DELETE");
  });

  test("auth, onboarding, baseline, mission, practice, roleplay, feedback, retry, review, progress and settings", async () => {
    expect(await client.getAccountEmail()).toBe(email);
    expect(await client.getSettings()).toBeNull();
    await client.onboard({
      goal: "daily_life",
      cefr: "B1",
      learnerLanguage: "zh-CN",
    });
    expect(await client.getSettings()).toEqual({
      goal: "daily_life",
      cefr: "B1",
      learnerLanguage: "zh-CN",
      hasBaseline: false,
    });
    // The real mobile baseline callback sends zero for its local microphone check.
    await client.submitBaseline(0);
    expect((await client.getSettings())?.hasBaseline).toBe(true);
    const before = await client.getProgress();
    expect(before.completedSessions).toBe(0);
    const mission = await client.getMission();
    expect(mission.scenarioKey).toBeTruthy();
    expect(mission.reason).not.toBe("");
    const recommendations = await client.getRecommendations();
    expect(
      recommendations.some(
        (item) => item.scenarioKey === "housing.viewing_apartment",
      ),
    ).toBe(true);
    const sessionId = await client.createSession("housing.viewing_apartment");
    expect(await client.getActiveSession()).toMatchObject({
      id: sessionId,
      state: "roleplay_active",
      meaningfulSpokenTurns: 0,
    });
    let count = 0;
    for (const transcript of [
      "Guten Tag, ich bin wegen der Wohnungsbesichtigung hier.",
      "Die Lage gefällt mir, weil die Wohnung sehr hell und ruhig ist.",
      "Wie hoch ist die Warmmiete und was ist in den Nebenkosten enthalten?",
      "Sind auch die Heizkosten enthalten, oder kommen sie noch dazu?",
      "Ab wann wäre die Wohnung verfügbar?",
      "Ich interessiere diese Wohnung und würde sie gern mieten.",
      "Welche Unterlagen brauchen Sie von mir?",
      "Wie wäre der nächste Schritt im Bewerbungsverfahren?",
    ]) {
      const confirmed = await client.submitRecordedSpeech(
        sessionId,
        transcript,
        2_800,
      );
      expect(confirmed).toBeGreaterThan(count);
      count = confirmed;
    }

    const feedback = await client.completeRoleplay(sessionId);
    expect(feedback.strength.length).toBeGreaterThan(0);
    expect(feedback.items.length).toBeGreaterThan(0);
    expect(feedback.retryPrompt).not.toBe("");
    await expect(
      client.rateFeedback(feedback.items[0]!.id, "helpful"),
    ).resolves.toBeUndefined();
    expect(await client.getActiveSession()).toMatchObject({
      id: sessionId,
      state: "retry_active",
    });
    // Exercise the same retrieval used when Today resumes an unfinished retry.
    expect(await client.getFeedback(sessionId)).toEqual(feedback);
    const retry = [
      "Ich interessiere mich für die Wohnung. Wie hoch ist die Warmmiete? Was ist der nächste Schritt?",
      ...feedback.items.map((item) => item.correctedDe),
    ].join(" ");
    expect(
      await client.submitRetry(sessionId, retry, 5_000),
      "Live assessor accepts the corrected target",
    ).toBe(true);
    expect(await client.getActiveSession()).toBeNull();

    // Bring only this temporary learner's newly generated reviews forward so
    // the due-review workflow can run without waiting for tomorrow. No payload
    // or assessment is fabricated; the running API created these rows.
    const reviews = (await admin(
      `/rest/v1/review_items?user_id=eq.${userId}&select=id`,
      "GET",
    )) as Array<{ id: string }>;
    expect(
      reviews.length,
      "Session creates persistent review items",
    ).toBeGreaterThan(0);
    await admin(
      `/rest/v1/review_items?user_id=eq.${userId}&origin_scenario_session_id=eq.${sessionId}`,
      "PATCH",
      { due_at: cloudStartedAt },
    );
    const due = await client.getReviews();
    expect(due.length).toBeGreaterThan(0);
    const review = due[0]!;
    expect(review.prompt).not.toBe("");
    await client.submitReview(review.id, "unassisted_success", "speech");
    expect(
      (await client.getReviews()).some((item) => item.id === review.id),
    ).toBe(false);
    const progress = await client.getProgress();
    expect(progress.completedSessions).toBe(before.completedSessions + 1);
    expect(progress.meaningfulSpeakingSeconds).toBeGreaterThanOrEqual(
      before.meaningfulSpeakingSeconds,
    );
    expect((await client.getMission()).scenarioKey).toBeTruthy();

    await client.onboard({
      goal: "work",
      cefr: "B2",
      learnerLanguage: "en-US",
    });
    expect(await client.getSettings()).toEqual({
      goal: "work",
      cefr: "B2",
      learnerLanguage: "en-US",
      hasBaseline: true,
    });
    const abandoned = await client.createSession("housing.viewing_apartment");
    await client.abandonSession(abandoned);
    expect(await client.getActiveSession()).toBeNull();
    await client.signOut();
    await expect(client.getProgress()).rejects.toThrow(/api_401/u);
  });
});

async function admin(path: string, method: string, body?: unknown) {
  return checkedJson(
    await fetch(`${supabaseUrl}${path}`, {
      method,
      signal: AbortSignal.timeout(30_000),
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
  if (!response.ok)
    throw new Error(`Cloud request failed with status ${response.status}`);
  const body = await response.text();
  return body ? (JSON.parse(body) as unknown) : undefined;
}
