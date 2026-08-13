/**
 * Guard against a silently green database job.
 *
 * The Step 4 and Step 5 suites gate themselves on `STEP5_DATABASE_URL` and use
 * `describe.skip` when it is absent. Vitest exits 0 when every test is skipped, so a
 * broken database step would turn CI green while proving nothing. This asserts the
 * suites actually executed.
 *
 * Uses the JSON reporter rather than scraping the human-readable summary: that
 * summary goes to stderr, is ANSI-coloured, and its wording is not a contract.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const url =
  process.env.STEP5_DATABASE_URL ??
  "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

const workspace = resolve(import.meta.dirname, "../packages/data-supabase");
const scratch = mkdtempSync(join(tmpdir(), "db-gate-"));
const reportPath = join(scratch, "report.json");

try {
  // `shell: true` on Windows: Node 24 refuses to spawnSync a .cmd shim directly.
  const isWindows = process.platform === "win32";
  const result = spawnSync(
    isWindows ? "npx.cmd" : "npx",
    ["vitest", "run", "--reporter=json", `--outputFile=${reportPath}`],
    {
      cwd: workspace,
      encoding: "utf8",
      env: { ...process.env, STEP5_DATABASE_URL: url },
      shell: isWindows,
    },
  );

  if (result.status !== 0) {
    console.error("Database suite exited non-zero.");
    console.error(result.stdout ?? "");
    console.error(result.stderr ?? "");
    process.exit(1);
  }

  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  const passed = report.numPassedTests ?? 0;
  const pending = report.numPendingTests ?? 0;
  const todo = report.numTodoTests ?? 0;
  const failed = report.numFailedTests ?? 0;
  const skipped = pending + todo;

  if (failed > 0) {
    console.error(`Database suite reported ${failed} failing test(s).`);
    process.exit(1);
  }
  if (skipped > 0) {
    console.error(
      `Database suite skipped ${skipped} test(s). The database gate must not skip in CI — check that the local Supabase stack is running and STEP5_DATABASE_URL is set.`,
    );
    process.exit(1);
  }
  if (passed === 0) {
    console.error("Database suite reported no passing tests.");
    process.exit(1);
  }

  console.log(`Database gate executed: ${passed} passed, 0 skipped.`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
