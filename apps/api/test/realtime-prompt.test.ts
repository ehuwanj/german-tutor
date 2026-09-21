import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createRealtimePromptRenderer } from "../src/realtime-prompt.js";

describe("Realtime prompt renderer", () => {
  const render = createRealtimePromptRenderer(
    resolve(process.cwd(), "..", "..", "content"),
  );

  it("renders the immutable prompt with scenario-owned values", () => {
    const prompt = render("housing.viewing_apartment");
    expect(prompt).toContain("Landlord or agent showing the apartment");
    expect(prompt).toContain("Willkommen");
    expect(prompt).not.toContain("{{");
    expect(prompt).toContain("at most 35 words per turn");
    expect(prompt).toContain("finish your sentence before yielding the turn");
  });

  it("refuses an unknown scenario instead of inventing instructions", () => {
    expect(() => render("missing.scenario")).toThrow(
      "realtime_scenario_prompt_not_found",
    );
  });
});
