import { afterEach, describe, expect, it, vi } from "vitest";
import { HttpLearningClient } from "./learning-client";
import { authErrorMessage } from "./auth-errors";

afterEach(() => vi.unstubAllGlobals());

function client() {
  return new HttpLearningClient("https://api.example.test", "", undefined, {
    url: "https://project.supabase.co",
    anonKey: "public-anon-key",
  });
}
const credentials = {
  email: "existing@example.test",
  password: "test-password",
};

describe("signup response handling", () => {
  it.each([
    { id: "obfuscated-user", identities: [] },
    { user: { id: "obfuscated-user", identities: [] } },
  ])(
    "rejects a duplicate even when Auth returns HTTP 200: %j",
    async (body) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response(JSON.stringify(body))),
      );
      await expect(client().signUp(credentials)).rejects.toThrow(
        "email_exists",
      );
    },
  );

  it.each(["user_already_exists", "email_exists"])(
    "preserves Auth's %s error code",
    async (code) => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(
            new Response(
              JSON.stringify({ code, msg: "User already registered" }),
              { status: 422 },
            ),
          ),
      );
      await expect(client().signUp(credentials)).rejects.toThrow(code);
      expect(authErrorMessage(new Error(code), "signUp")).toBe(
        "Diese E-Mail-Adresse ist bereits registriert. Melde dich an oder verwende eine andere E-Mail-Adresse.",
      );
    },
  );

  it("keeps the confirmation message for a real signup awaiting confirmation", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({
              id: "new-user",
              identities: [{ id: "email-identity", provider: "email" }],
            }),
          ),
        ),
    );
    await expect(client().signUp(credentials)).rejects.toThrow(
      "email_confirmation_required",
    );
  });

  it.each([{}, { id: "unknown-user" }])(
    "does not invent a confirmation requirement for incomplete responses: %j",
    async (body) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response(JSON.stringify(body))),
      );
      await expect(client().signUp(credentials)).rejects.toThrow("auth_failed");
    },
  );

  it("does not classify a sign-in without a token as duplicate signup", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ id: "user", identities: [] })),
        ),
    );
    await expect(client().signIn(credentials)).rejects.toThrow("auth_failed");
  });

  it("allows retrying with another email and uses only the successful session token", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "duplicate", identities: [] })),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: "new-session-token" })),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const api = client();
    await expect(api.signUp(credentials)).rejects.toThrow("email_exists");
    await expect(
      api.signUp({ ...credentials, email: "another@example.test" }),
    ).resolves.toBeUndefined();
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toMatchObject({
      email: "another@example.test",
    });
    await api.rateFeedback("feedback-id", "helpful");
    expect(fetchMock.mock.calls[2]![1].headers.authorization).toBe(
      "Bearer new-session-token",
    );
  });

  it("uses a signup-specific fallback without exposing provider messages", () => {
    expect(
      authErrorMessage(new Error("internal provider details"), "signUp"),
    ).toContain("Das Konto konnte nicht erstellt werden");
    expect(
      authErrorMessage(new Error("invalid_credentials"), "signIn"),
    ).toContain("E-Mail-Adresse oder Passwort ist falsch");
  });
});
