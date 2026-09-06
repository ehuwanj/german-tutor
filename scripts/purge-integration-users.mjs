import { existsSync } from "node:fs";
import { resolve } from "node:path";

const envFile = resolve(process.cwd(), process.env.CLOUD_TEST_ENV_FILE ?? ".env.cloud");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const supabaseUrl = required("SUPABASE_URL").replace(/\/$/u, "");
const adminKey = required("SUPABASE_SERVICE_ROLE_KEY");
const confirm = process.argv.includes("--confirm");
const pattern = /^integration\.scenario\.\d+\.rest-it-[a-z0-9-]+@example\.test$/u;
const headers = {
  apikey: adminKey,
  ...(adminKey.startsWith("sb_secret_")
    ? {}
    : { Authorization: `Bearer ${adminKey}` }),
  "Content-Type": "application/json",
};

const response = await fetch(
  `${supabaseUrl}/auth/v1/admin/users?page=1&per_page=1000`,
  { headers },
);
const payload = await checkedJson(response);
const users = (payload.users ?? []).filter((user) => pattern.test(user.email ?? ""));

if (!confirm) {
  console.log(`Dry run: ${users.length} tagged integration user(s) would be deleted.`);
  console.log("Run with --confirm to delete them.");
  process.exit(0);
}

for (const user of users) {
  await checkedJson(
    await fetch(`${supabaseUrl}/auth/v1/admin/users/${user.id}`, {
      method: "DELETE",
      headers,
    }),
  );
}
console.log(`Deleted ${users.length} tagged integration user(s).`);

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

async function checkedJson(response) {
  const text = await response.text();
  if (!response.ok)
    throw new Error(`${response.status} ${response.url}: ${text.slice(0, 2_000)}`);
  return text ? JSON.parse(text) : {};
}
