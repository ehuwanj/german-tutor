import { execFileSync, execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

if (!process.env.STORAGE_TEST_API_URL) {
  const status = JSON.parse(
    execSync("npx supabase status --output json", {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }),
  );
  const serviceKey = status.SERVICE_ROLE_KEY;
  const anonKey = status.ANON_KEY;
  if (!serviceKey || !anonKey) {
    // `supabase db start` brings up only Postgres, which is enough for the SQL and
    // Step 5 suites but not for Storage. Failing with a raw error here reads like a
    // broken test; say what is actually missing and how to get it.
    throw new Error(
      [
        "Local Supabase API credentials are unavailable.",
        "The Storage suite needs the full stack, not just the database container.",
        "Run `npx supabase start` (not `supabase db start`), then retry `npm run test:storage`.",
        "To point at an already-running stack instead, set STORAGE_TEST_API_URL.",
      ].join("\n"),
    );
  }

  const container = "supabase_storage_german-tutor";
  const target = "/tmp/test-storage.mjs";
  execFileSync("docker", [
    "cp",
    fileURLToPath(import.meta.url),
    `${container}:${target}`,
  ]);
  execFileSync(
    "docker",
    [
      "exec",
      "-e",
      "STORAGE_TEST_API_URL=http://supabase_kong_german-tutor:8000",
      "-e",
      `STORAGE_TEST_SERVICE_KEY=${serviceKey}`,
      "-e",
      `STORAGE_TEST_ANON_KEY=${anonKey}`,
      container,
      "node",
      target,
    ],
    { stdio: "inherit" },
  );
  process.exit(0);
}

const apiUrl = process.env.STORAGE_TEST_API_URL;
const serviceKey = process.env.STORAGE_TEST_SERVICE_KEY;
const anonKey = process.env.STORAGE_TEST_ANON_KEY;
if (!apiUrl || !serviceKey || !anonKey) {
  throw new Error("Local Supabase API credentials are unavailable");
}

const bucket = "learner-audio";
const objectKey = "storage-test/probe.webm";
const objectUrl = `${apiUrl}/storage/v1/object/${bucket}/${objectKey}`;
const serviceHeaders = {
  apikey: serviceKey,
  authorization: `Bearer ${serviceKey}`,
};

async function expectStatus(response, allowed, operation) {
  if (!allowed.includes(response.status)) {
    const detail = await response.text();
    throw new Error(`${operation} returned ${response.status}: ${detail}`);
  }
}

try {
  const upload = await fetch(objectUrl, {
    method: "POST",
    headers: {
      ...serviceHeaders,
      "content-type": "audio/webm",
      "x-upsert": "true",
    },
    body: new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]),
  });
  await expectStatus(upload, [200], "private upload");

  const direct = await fetch(objectUrl, {
    headers: { apikey: anonKey, authorization: `Bearer ${anonKey}` },
  });
  if (direct.status === 200) {
    throw new Error("anonymous access unexpectedly read a private audio object");
  }

  const signed = await fetch(
    `${apiUrl}/storage/v1/object/sign/${bucket}/${objectKey}`,
    {
      method: "POST",
      headers: { ...serviceHeaders, "content-type": "application/json" },
      body: JSON.stringify({ expiresIn: 300 }),
    },
  );
  await expectStatus(signed, [200], "signed URL creation");
  const payload = await signed.json();
  if (typeof payload.signedURL !== "string") {
    throw new Error("Storage did not return a signed URL");
  }

  const download = await fetch(`${apiUrl}/storage/v1${payload.signedURL}`);
  await expectStatus(download, [200], "signed download");
  const bytes = new Uint8Array(await download.arrayBuffer());
  if (bytes.length !== 4) throw new Error("signed download returned wrong bytes");

  console.log("Verified private upload, anonymous denial, and 300-second signed download.");
} finally {
  const cleanup = await fetch(objectUrl, {
    method: "DELETE",
    headers: serviceHeaders,
  });
  await expectStatus(cleanup, [200, 404], "storage cleanup");
}
