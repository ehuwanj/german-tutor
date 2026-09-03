import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthSession, type SessionStorage } from "./auth-session";

const config = { url: "https://auth.example.test", anonKey: "public-key" };
function storage(): SessionStorage {
  const values = new Map<string, string>();
  return {
    getItem: async (key) => values.get(key) ?? null,
    setItem: async (key, value) => {
      values.set(key, value);
    },
    removeItem: async (key) => {
      values.delete(key);
    },
  };
}
const tokens = {
  access_token: "access",
  refresh_token: "refresh",
  expires_in: 3600,
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe("persistent login", () => {
  it("restores a new app instance and saves the rotated refresh token", async () => {
    const store = storage();
    const first = new AuthSession(config, store);
    await first.accept(tokens);
    await first.checkpoint("today");
    const fetchMock = vi
      .fn()
      .mockImplementation(
        async () =>
          new Response(JSON.stringify({ ...tokens, refresh_token: "rotated" })),
      );
    vi.stubGlobal("fetch", fetchMock);
    const next = new AuthSession(config, store);
    expect(await next.restore()).toBe("today");
    expect(await next.token()).toBe("access");
    await new AuthSession(config, store).restore();
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({
      refresh_token: "rotated",
    });
  });
  it("renews expired access tokens once for simultaneous API requests", async () => {
    const session = new AuthSession(config, storage());
    await session.accept(tokens);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3600_000);
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ ...tokens, access_token: "renewed" })),
      );
    vi.stubGlobal("fetch", fetchMock);
    expect(await Promise.all([session.token(), session.token()])).toEqual([
      "renewed",
      "renewed",
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("keeps the saved session after a network failure so retry can recover", async () => {
    const store = storage();
    await new AuthSession(config, store).accept(tokens);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await expect(new AuthSession(config, store).restore()).rejects.toThrow(
      "offline",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify(tokens))),
    );
    expect(await new AuthSession(config, store).restore()).toBe("onboarding");
  });
  it("clears revoked sessions and keeps signed-out users signed out", async () => {
    const store = storage();
    const session = new AuthSession(config, store);
    await session.accept(tokens);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ error_code: "refresh_token_not_found" }),
            { status: 400 },
          ),
        ),
    );
    expect(await new AuthSession(config, store).restore()).toBeNull();
    await session.accept(tokens);
    await session.signOut();
    expect(await new AuthSession(config, store).restore()).toBeNull();
  });
});
