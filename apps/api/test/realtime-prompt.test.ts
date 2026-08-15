import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createRealtimePromptRenderer } from "../src/realtime-prompt.js";

describe("Realtime prompt renderer", () => {
  const render = createRealtimePromptRenderer(
    resolve(process.cwd(), "..", "..", "content"),
  );

  it("renders the immutable prompt with scenario-owned values", () => {
    const prompt = render("housing.apartment_viewing");
    expect(prompt).toContain("Landlord or property manager");
    expect(prompt).toContain("Schön, dass Sie da sind");
    expect(prompt).not.toContain("{{");
  });

  it("refuses an unknown scenario instead of inventing instructions", () => {
    expect(() => render("missing.scenario")).toThrow(
      "realtime_scenario_prompt_not_found",
    );
  });
});
