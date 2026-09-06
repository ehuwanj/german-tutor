import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

/** Shared by live suites only. Never imported by the ordinary unit-test setup. */
export function loadCloudTestEnvironment(
  root = resolve(import.meta.dirname, ".."),
) {
  // The optional root is for isolated unit fixtures. Live suites use the
  // repository root, with no shell override or example-file fallback.
  const file = resolve(root, ".env.cloud");
  if (!existsSync(file))
    throw new Error(
      "Missing .env.cloud: copy .env.cloud.example to .env.cloud at the repository root and configure it",
    );
  const cloud = parseEnv(readFileSync(file, "utf8"));

  for (const name of [
    "API_BASE_URL",
    "SUPABASE_URL",
    "SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
  ]) {
    const value = cloud[name];
    if (!value || /<|YOUR|PLACEHOLDER/u.test(value))
      throw new Error(`Configure ${name} in .env.cloud`);
  }
  for (const name of ["API_BASE_URL", "SUPABASE_URL"]) {
    let url: URL;
    try {
      url = new URL(cloud[name]!);
    } catch {
      throw new Error(`${name} must be a valid cloud HTTPS URL`);
    }
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    )
      throw new Error(`${name} must be a cloud HTTPS URL`);
  }
  if (cloud.CONFIRM_CLOUD_WRITE !== "true")
    throw new Error(
      "CONFIRM_CLOUD_WRITE=true is required: live tests create temporary learners and call the configured AI provider",
    );
  return cloud;
}
