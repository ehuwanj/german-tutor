import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("API configuration", () => {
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
});
