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

// Probe with a real query: `pg_isready` can report success while the server is
// still finishing startup and refusing socket connections.
let ready = false;
for (let attempt = 0; attempt < 90; attempt++) {
  const check = docker([
    "exec",
    CONTAINER,
    "psql",
    "-U",
    "postgres",
    "-tAc",
    "select 1",
  ]);
  if (check.status === 0 && (check.stdout ?? "").trim() === "1") {
    ready = true;
    break;
  }
  sleepMs(1000);
}
if (!ready) {
  console.error(`${CONTAINER} did not become ready`);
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
    process.exit(1);
  }
}

console.log(`${CONTAINER} ready with ${files.length} SQL file(s) applied.`);
console.log(URL);
