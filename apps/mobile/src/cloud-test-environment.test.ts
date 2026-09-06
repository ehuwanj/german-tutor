import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { loadCloudTestEnvironment } from "../../../scripts/cloud-test-environment.mjs";

let directory: string;
let file: string;
const values = {
  API_BASE_URL: "https://test-api.europe-west3.run.app",
  SUPABASE_URL: "https://test-project.supabase.co",
  SUPABASE_ANON_KEY: "unit-public-key",
  SUPABASE_SERVICE_ROLE_KEY: "unit-admin-key",
  CONFIRM_CLOUD_WRITE: "true",
};
function fixture(overrides: Partial<typeof values> = {}) {
  writeFileSync(
    file,
    Object.entries({ ...values, ...overrides })
      .map(([key, value]) => `export ${key}="${value}"`)
      .join("\n"),
  );
}
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "vmate-cloud-env-unit-"));
  file = join(directory, ".env.cloud");
  // Never read the developer's real cloud file or credentials in unit tests.
  for (const key of Object.keys(values)) vi.stubEnv(key, undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(directory, { recursive: true, force: true });
});

test("loads only the cloud file and ignores shell overrides", () => {
  fixture();
  vi.stubEnv("API_BASE_URL", "https://override.europe-west3.run.app");
  vi.stubEnv("CLOUD_TEST_ENV_FILE", "ignored-other-file");
  const cloud = loadCloudTestEnvironment(directory);
  expect(cloud).toEqual(values);
  expect(process.env.SUPABASE_ANON_KEY).toBeUndefined();
});

test("missing .env.cloud fails even with an example file and exported credentials", () => {
  writeFileSync(
    join(directory, ".env.cloud.example"),
    "API_BASE_URL=https://example.test",
  );
  for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
  expect(() => loadCloudTestEnvironment(directory)).toThrow(
    "Missing .env.cloud",
  );
});

test.each([
  ["SUPABASE_SERVICE_ROLE_KEY", "", "Configure SUPABASE_SERVICE_ROLE_KEY"],
  ["API_BASE_URL", "http://localhost:8080", "cloud HTTPS URL"],
  ["API_BASE_URL", "not-a-url", "valid cloud HTTPS URL"],
  ["SUPABASE_URL", "https://<PROJECT>.supabase.co", "Configure SUPABASE_URL"],
  ["CONFIRM_CLOUD_WRITE", "false", "CONFIRM_CLOUD_WRITE=true is required"],
])(
  "rejects invalid %s without making network requests",
  (key, value, message) => {
    fixture({ [key]: value });
    expect(() => loadCloudTestEnvironment(directory)).toThrow(message);
  },
);
