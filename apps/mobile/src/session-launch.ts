import type { ActiveSession, LearningClient } from "./learning-client";

type LaunchResult =
  | { kind: "conflict"; active: ActiveSession }
  | { kind: "retry"; active: ActiveSession }
  | { kind: "roleplay"; id: string; scenarioKey: string; spokenTurns: number };

export async function launchSession(
  client: Pick<
    LearningClient,
    "getActiveSession" | "createSession" | "abandonSession"
  >,
  scenarioKey: string,
  intent: "new" | "resume",
  replaceSessionId?: string,
  isCurrent = () => true,
): Promise<LaunchResult | null> {
  const active = await client.getActiveSession?.();
  if (!isCurrent()) return null;
  if (intent === "resume") {
    if (!active) throw new Error("session_no_longer_active");
    if (active.state === "retry_active") return { kind: "retry", active };
    return {
      kind: "roleplay",
      id: active.id,
      scenarioKey: active.scenarioKey,
      spokenTurns: active.meaningfulSpokenTurns,
    };
  }
  if (active) {
    // Never replace a different session if another device changed it since confirmation.
    if (active.id !== replaceSessionId) return { kind: "conflict", active };
    await client.abandonSession(active.id);
    if (!isCurrent()) return null;
  }
  const id = await client.createSession(scenarioKey);
  return { kind: "roleplay", id, scenarioKey, spokenTurns: 0 };
}
