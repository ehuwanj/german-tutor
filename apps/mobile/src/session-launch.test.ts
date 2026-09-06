import { describe, expect, it, vi } from "vitest";
import { launchSession } from "./session-launch";

const active = {
  id: "old",
  scenarioKey: "housing.viewing_apartment",
  state: "retry_active",
  meaningfulSpokenTurns: 5,
};
function client(session: typeof active | null = active) {
  return {
    getActiveSession: vi.fn().mockResolvedValue(session),
    createSession: vi.fn().mockResolvedValue("new"),
    abandonSession: vi.fn().mockResolvedValue(undefined),
  };
}
describe("roleplay entry intent", () => {
  it("does not redirect a new scenario to an old retry or discard it silently", async () => {
    const api = client();
    expect(
      await launchSession(api, "workplace.ask_clarification", "new"),
    ).toEqual({ kind: "conflict", active });
    expect(api.abandonSession).not.toHaveBeenCalled();
    expect(api.createSession).not.toHaveBeenCalled();
  });
  it("starts the selected scenario after explicit replacement", async () => {
    const api = client();
    expect(
      await launchSession(api, "workplace.ask_clarification", "new", "old"),
    ).toEqual({
      kind: "roleplay",
      id: "new",
      scenarioKey: "workplace.ask_clarification",
      spokenTurns: 0,
    });
    expect(api.abandonSession).toHaveBeenCalledWith("old");
    expect(api.createSession).toHaveBeenCalledWith(
      "workplace.ask_clarification",
    );
    expect(api.abandonSession.mock.invocationCallOrder[0]).toBeLessThan(
      api.createSession.mock.invocationCallOrder[0]!,
    );
  });
  it("resumes retry only on the explicit resume path", async () => {
    expect(await launchSession(client(), "other", "resume")).toEqual({
      kind: "retry",
      active,
    });
  });
  it("resumes the existing conversation and its turn count", async () => {
    expect(
      await launchSession(
        client({ ...active, state: "roleplay_active" }),
        "other",
        "resume",
      ),
    ).toEqual({
      kind: "roleplay",
      id: "old",
      scenarioKey: active.scenarioKey,
      spokenTurns: 5,
    });
  });
  it("starts fresh when no session is active", async () => {
    const api = client(null);
    expect((await launchSession(api, "selected", "new"))?.kind).toBe(
      "roleplay",
    );
    expect(api.createSession).toHaveBeenCalledWith("selected");
  });
  it("does not abandon a different session after a stale confirmation", async () => {
    const api = client({ ...active, id: "changed" });
    expect((await launchSession(api, "selected", "new", "old"))?.kind).toBe(
      "conflict",
    );
    expect(api.abandonSession).not.toHaveBeenCalled();
  });
  it("does not create a new session if abandonment fails", async () => {
    const api = client();
    api.abandonSession.mockRejectedValue(new Error("network"));
    await expect(launchSession(api, "selected", "new", "old")).rejects.toThrow(
      "network",
    );
    expect(api.createSession).not.toHaveBeenCalled();
  });
  it("does not replace a session after navigating away", async () => {
    const api = client();
    expect(
      await launchSession(api, "selected", "new", "old", () => false),
    ).toBeNull();
    expect(api.abandonSession).not.toHaveBeenCalled();
  });
});
