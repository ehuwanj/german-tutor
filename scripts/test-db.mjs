/**
 * Brings up a dedicated PostgreSQL container for the Step 5 and Step 9 suites.
 *
 * Those suites need Postgres plus a small auth shim — not the API gateway, storage,
 * or edge runtime. Depending on the full Supabase stack made the gate fragile: on a
 * machine with any service already bound to the gateway port, `supabase start`
 * fails its health checks and the database tests silently skip.
 *
 * Usage:
 *   node scripts/test-db.mjs up     start, apply bootstrap + migrations
 *   node scripts/test-db.mjs down   remove the container
 *   node scripts/test-db.mjs url    print the connection string
 */

import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";

const CONTAINER = "ai-tutor-test-db";
const PORT = process.env.TEST_DB_PORT ?? "55432";
const IMAGE = "postgres:17-alpine";
const URL = `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`;

const root = resolve(import.meta.dirname, "..");
const command = process.argv[2] ?? "up";

function docker(args, options = {}) {
  return spawnSync("docker", args, { encoding: "utf8", ...options });
}

function printContainerDiagnostics() {
  const state = docker([
    "inspect",
    "--format",
    "status={{.State.Status}} exit={{.State.ExitCode}} error={{.State.Error}}",
    CONTAINER,
  ]);
  const logs = docker(["logs", "--tail", "100", CONTAINER]);
  console.error((state.stdout ?? state.stderr ?? "").trim());
  console.error((logs.stdout ?? logs.stderr ?? "").trim());
}

if (command === "url") {
  console.log(URL);
  process.exit(0);
}

if (command === "down") {
  docker(["rm", "-f", CONTAINER]);
  console.log(`Removed ${CONTAINER}`);
  process.exit(0);
}

// up
docker(["rm", "-f", CONTAINER]);
const started = docker([
  "run",
  "-d",
  "--name",
  CONTAINER,
  "-e",
  "POSTGRES_PASSWORD=postgres",
  "-p",
  `${PORT}:5432`,
  IMAGE,
]);
if (started.status !== 0) {
  console.error(started.stderr ?? "docker run failed");
  process.exit(1);
}

/** Blocking sleep that works on every platform, unlike shelling out to `sleep`. */
function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// The official image starts a temporary PostgreSQL server during initdb, stops
// it, and then execs the final server as PID 1. A query can succeed against that
// temporary server and be followed immediately by "socket not found". Require
// PID 1 to be the final postgres process as well as accepting a real TCP query.
let ready = false;
for (let attempt = 0; attempt < 90; attempt++) {
  const finalServer = docker([
    "exec",
    CONTAINER,
    "sh",
    "-c",
    'test "$(cat /proc/1/comm)" = postgres',
  ]);
  const check = docker([
    "exec",
    CONTAINER,
    "psql",
    "-h",
    "127.0.0.1",
    "-U",
    "postgres",
    "-tAc",
    "select 1",
  ]);
  if (
    finalServer.status === 0 &&
    check.status === 0 &&
    (check.stdout ?? "").trim() === "1"
  ) {
    ready = true;
    break;
  }
  sleepMs(1000);
}
if (!ready) {
  console.error(`${CONTAINER} did not become ready`);
  printContainerDiagnostics();
  process.exit(1);
}

const files = [
  resolve(root, "supabase/test-support/bootstrap-auth.sql"),
  ...readdirSync(resolve(root, "supabase/migrations"))
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => resolve(root, "supabase/migrations", name)),
];

for (const file of files) {
  const copied = docker(["cp", file, `${CONTAINER}:/tmp/apply.sql`]);
  if (copied.status !== 0) {
    console.error(copied.stderr ?? `failed copying ${file}`);
    process.exit(1);
  }
  const applied = docker([
    "exec",
    CONTAINER,
    "psql",
    "-h",
    "127.0.0.1",
    "-U",
    "postgres",
    "-v",
    "ON_ERROR_STOP=1",
    "-q",
    "-f",
    "/tmp/apply.sql",
  ]);
  if (applied.status !== 0) {
    console.error(`Failed applying ${file}`);
    console.error(applied.stderr ?? "");
    printContainerDiagnostics();
    process.exit(1);
  }
}

console.log(`${CONTAINER} ready with ${files.length} SQL file(s) applied.`);
console.log(URL);
