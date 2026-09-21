import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("API configuration", () => {
  it("gives speech headroom while preserving explicit deployment limits", () => {
    expect(loadConfig({}).OPENAI_REALTIME_MAX_OUTPUT_TOKENS).toBe(1024);
    expect(
      loadConfig({ OPENAI_REALTIME_MAX_OUTPUT_TOKENS: "2048" })
        .OPENAI_REALTIME_MAX_OUTPUT_TOKENS,
    ).toBe(2048);
    for (const value of ["0", "4097", "invalid"])
      expect(() =>
        loadConfig({ OPENAI_REALTIME_MAX_OUTPUT_TOKENS: value }),
      ).toThrow();
  });
  it("treats an empty optional realtime prompt override as absent", () => {
    expect(
      loadConfig({ OPENAI_REALTIME_INSTRUCTIONS: "" })
        .OPENAI_REALTIME_INSTRUCTIONS,
    ).toBeUndefined();
  });

  it("derives Supabase JWT verification endpoints from the project URL", () => {
    const config = loadConfig({
      SUPABASE_URL: "https://project-ref.supabase.co",
    });
    expect(config.SUPABASE_JWKS_URL).toBe(
      "https://project-ref.supabase.co/auth/v1/.well-known/jwks.json",
    );
    expect(config.SUPABASE_JWT_ISSUER).toBe(
      "https://project-ref.supabase.co/auth/v1",
    );
  });

  it("requires complete OpenAI-compatible analysis configuration", () => {
    expect(() =>
      loadConfig({ AI_ANALYSIS_PROVIDER: "openai-compatible" }),
    ).toThrow(/AI_ANALYSIS_API_KEY/u);
    expect(
      loadConfig({
        AI_ANALYSIS_PROVIDER: "openai-compatible",
        AI_ANALYSIS_API_KEY: "secret",
        AI_ANALYSIS_MODEL: "deepseek-model-snapshot",
        AI_ANALYSIS_BASE_URL: "https://api.example.test/v1",
      }).AI_ANALYSIS_PROVIDER,
    ).toBe("openai-compatible");
  });

  it("does not silently fall back when OpenAI analysis is selected", () => {
    expect(() => loadConfig({ AI_ANALYSIS_PROVIDER: "openai" })).toThrow(
      /OPENAI_API_KEY/u,
    );
  });
});
