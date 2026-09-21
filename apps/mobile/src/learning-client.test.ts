import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeLearningClient, HttpLearningClient } from "./learning-client";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("deterministic fake learning loop", () => {
  it("loads the scenario vocabulary through the authenticated application API", async () => {
    const payload = {
      scenarioKey: "housing.viewing_apartment",
      scenarioVersion: 2,
      items: [],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(payload)));
    vi.stubGlobal("fetch", fetchMock);
    const client = new HttpLearningClient(
      "https://api.example.test",
      "learner-token",
    );
    await expect(
      client.getScenarioVocabulary(payload.scenarioKey),
    ).resolves.toEqual(payload);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://api.example.test/v1/scenarios/housing.viewing_apartment/vocabulary",
    );
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({
      authorization: "Bearer learner-token",
    });
  });
  it.each([
    [{ first_name: "  Anna Maria  " }, "Anna Maria"],
    [{ given_name: "Léa" }, "Léa"],
    [{ first_name: " ", given_name: "Mei" }, "Mei"],
    [{ first_name: 42, full_name: "Do not guess" }, null],
    [null, null],
  ])(
    "reads only an explicit account first name: %j",
    async (metadata, expected) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              email: "learner@example.test",
              user_metadata: metadata,
            }),
          ),
        ),
      );
      const client = new HttpLearningClient(
        "https://api.example.test",
        "token",
      );
      expect(await client.getAccountProfile()).toEqual({
        email: "learner@example.test",
        firstName: expected,
      });
    },
  );
  it("reuses the retry payload after a lost response to avoid duplicate evidence", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ producedTarget: true })),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ state: "completed" })),
      );
    vi.stubGlobal("fetch", fetchMock);
    const client = new HttpLearningClient("https://api.example.test", "token");
    await expect(
      client.submitRetry("session", "Ich möchte mich anmelden.", 4200),
    ).rejects.toThrow("network");
    expect(
      await client.submitRetry("session", "Ich möchte mich anmelden.", 4200),
    ).toBe(true);
    expect(fetchMock.mock.calls[0]![1].body).toEqual(
      fetchMock.mock.calls[1]![1].body,
    );
    expect(fetchMock.mock.calls[0]![1].headers["idempotency-key"]).toEqual(
      fetchMock.mock.calls[1]![1].headers["idempotency-key"],
    );
    expect(fetchMock.mock.calls[2]![1].headers["idempotency-key"]).toBe(
      "complete-session",
    );
  });
  it("loads account email from Auth with the current token, including restored sessions", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ email: "learner@example.test" })),
      );
    vi.stubGlobal("fetch", fetchMock);
    const client = new HttpLearningClient(
      "https://api.example.test",
      "restored-token",
      undefined,
      { url: "https://auth.example.test", anonKey: "public-key" },
    );
    expect(await client.getAccountEmail()).toBe("learner@example.test");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://auth.example.test/auth/v1/user",
      {
        headers: {
          apikey: "public-key",
          authorization: "Bearer restored-token",
        },
      },
    );
  });
  it("sends actual retry speech duration without completing a failed attempt", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ producedTarget: false })),
      );
    vi.stubGlobal("fetch", fetchMock);
    const client = new HttpLearningClient("https://api.example.test", "token");
    expect(
      await client.submitRetry("session", "Ich möchte mich anmelden.", 4200),
    ).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      JSON.parse(fetchMock.mock.calls[0]![1].body).utterance,
    ).toMatchObject({
      transcript: "Ich möchte mich anmelden.",
      speechMs: 4200,
      sourceTrust: "client_relayed",
    });
  });
  it("reflects a completed speaking session in review and progress", async () => {
    const client = new FakeLearningClient();
    await client.submitBaseline(120);
    const sessionId = await client.createSession("housing.viewing_apartment");
    await client.submitSpeech(
      sessionId,
      "Ich interessiere mich für die Wohnung.",
    );
    await client.completeRoleplay(sessionId);
    expect(await client.getReviews()).toHaveLength(1);
    expect(await client.getProgress()).toMatchObject({
      completedSessions: 1,
      speakingDays: 1,
      newlyProducedExpressions: 1,
    });
  });

  it("sends the learner-selected explanation language during onboarding", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        userId: "00000000-0000-4000-8000-000000000001",
        estimatedCefr: "B1",
        nextStep: "baseline_speaking",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const client = new HttpLearningClient(
      "https://api.example.test",
      "test-token",
    );
    await client.onboard({
      goal: "daily_life",
      cefr: "B1",
      learnerLanguage: "fr-FR",
    });

    const [, init] = fetchMock.mock.calls[0]!;
    expect(JSON.parse(String(init.body))).toMatchObject({
      learnerLanguage: "fr-FR",
    });
  });

  it("loads persisted settings to distinguish first login from a returning learner", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          goal: "work",
          cefr: "B2",
          learnerLanguage: "en-US",
          hasBaseline: true,
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const client = new HttpLearningClient(
      "https://api.example.test",
      "test-token",
    );

    await expect(client.getSettings()).resolves.toMatchObject({
      goal: "work",
      hasBaseline: true,
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://api.example.test/v1/settings",
    );
  });

  it("exchanges Supabase credentials for a user access token", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: "user-access-token" }),
      })
      .mockResolvedValueOnce({ ok: true, status: 204 });
    vi.stubGlobal("fetch", fetchMock);
    const client = new HttpLearningClient(
      "https://api.example.test",
      "",
      undefined,
      { url: "https://project.supabase.co", anonKey: "public-anon-key" },
    );

    await client.signIn({
      email: "learner@example.test",
      password: "secret12",
    });
    await client.rateFeedback("feedback-id", "helpful");

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://project.supabase.co/auth/v1/token?grant_type=password",
    );
    expect(fetchMock.mock.calls[1]?.[1]?.headers).toMatchObject({
      authorization: "Bearer user-access-token",
    });
  });

  it("accepts successful no-content API responses", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204 });
    vi.stubGlobal("fetch", fetchMock);
    const client = new HttpLearningClient("https://api.example.test", "token");

    await expect(
      client.rateFeedback("feedback-id", "helpful"),
    ).resolves.toBeUndefined();
    await expect(
      client.submitReview("review-id", "unassisted_success", "speech"),
    ).resolves.toBeUndefined();
  });

  it("waits for asynchronous cloud analysis before returning feedback", async () => {
    const sessionResponse = {
      ok: true,
      status: 200,
      json: async () => ({ state: "analysis_pending" }),
    };
    const pendingFeedback = { ok: false, status: 500 };
    const readyFeedback = {
      ok: true,
      status: 200,
      json: async () => ({
        taskSuccess: "full",
        strength: { title: "Gut nachgefragt." },
        items: [],
        retryTask: { prompt: "Frage noch einmal nach." },
      }),
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(sessionResponse)
      .mockResolvedValueOnce(sessionResponse)
      .mockResolvedValueOnce(sessionResponse)
      .mockResolvedValueOnce(pendingFeedback)
      .mockResolvedValueOnce(readyFeedback)
      .mockResolvedValueOnce(sessionResponse);
    vi.stubGlobal("fetch", fetchMock);
    const client = new HttpLearningClient("https://api.example.test", "token", {
      intervalMs: 0,
      timeoutMs: 1_000,
    });

    await expect(client.completeRoleplay("session-id")).resolves.toMatchObject({
      taskSuccess: "full",
      strength: "Gut nachgefragt.",
    });
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });
});

it("retries a failed roleplay transition without creating another session", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ id: "session-1" })))
    .mockResolvedValueOnce(new Response("{}"))
    .mockRejectedValueOnce(new TypeError("network interrupted"))
    .mockResolvedValueOnce(new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);
  const client = new HttpLearningClient("https://api.example.test", "token");
  await expect(
    client.createSession("daily_life.delivery_problem"),
  ).rejects.toThrow();
  await expect(
    client.createSession("daily_life.delivery_problem"),
  ).resolves.toBe("session-1");
  expect(fetchMock).toHaveBeenCalledTimes(4);
  expect(fetchMock.mock.calls[3]![0]).toContain(
    "session-1/commands/start_roleplay",
  );
  expect(fetchMock.mock.calls[3]![1].headers["idempotency-key"]).toBe(
    fetchMock.mock.calls[2]![1].headers["idempotency-key"],
  );
});

it("reads only the signed-in learner's active session with their JWT", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(JSON.stringify([{ id: "active-session" }])),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: "active-session",
          scenarioKey: "housing.viewing_apartment",
          state: "roleplay_active",
          meaningfulSpokenTurns: 2,
        }),
      ),
    );
  vi.stubGlobal("fetch", fetchMock);
  const client = new HttpLearningClient(
    "https://api.example.test",
    "learner-jwt",
    undefined,
    { url: "https://auth.example.test", anonKey: "public-key" },
  );
  expect(await client.getActiveSession()).toMatchObject({
    id: "active-session",
    meaningfulSpokenTurns: 2,
  });
  expect(fetchMock.mock.calls[0]![1].headers).toEqual({
    apikey: "public-key",
    authorization: "Bearer learner-jwt",
  });
});
