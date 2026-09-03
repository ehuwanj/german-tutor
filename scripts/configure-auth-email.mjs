import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cloud = parseEnv(readFileSync(resolve(root, ".env.cloud"), "utf8"));
const settings = JSON.parse(readFileSync(resolve(root, "supabase/auth-email-settings.json"), "utf8"));
const template = readFileSync(resolve(root, settings.confirmation_template), "utf8");
const project = new URL(cloud.SUPABASE_URL).hostname.split(".")[0];
if (!/^[a-z0-9]{20}$/.test(project)) throw new Error("Expected a hosted Supabase project URL");
if (!template.includes("{{ .ConfirmationURL }}") || /localhost|127\.0\.0\.1/.test(template)) {
  throw new Error("The confirmation template must use Supabase's confirmation URL");
}
const apply = process.argv.includes("--apply");
const redirectOnly = process.argv.includes("--redirect-only");
if (!apply) {
  console.log(JSON.stringify({ project, site_url: settings.site_url, redirect_urls: settings.redirect_urls, subject: settings.mailer_subjects_confirmation, template: settings.confirmation_template }, null, 2));
  console.log("Preview only. Use --apply with SUPABASE_ACCESS_TOKEN to update the hosted settings.");
} else {
  const token = process.env.SUPABASE_ACCESS_TOKEN || cloud.SUPABASE_ACCESS_TOKEN;
  if (!token) throw new Error("SUPABASE_ACCESS_TOKEN is required. A service-role key cannot change hosted Auth settings.");
  const endpoint = `https://api.supabase.com/v1/projects/${project}/config/auth`;
  async function request(method, body) {
    const response = await fetch(endpoint, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error(`Supabase Auth settings request failed (${response.status})`);
    return response.json();
  }
  const current = await request("GET");
  const existing = String(current.uri_allow_list ?? "").split(",").map(value => value.trim()).filter(Boolean);
  const redirects = existing.filter(value => {
    try {
      const host = new URL(value).hostname;
      return host !== "localhost" && !host.endsWith(".localhost") && !host.startsWith("127.") && host !== "[::1]";
    } catch { return true; }
  });
  const patch = {
    site_url: settings.site_url,
    uri_allow_list: [...new Set([...redirects, ...settings.redirect_urls])].join(","),
    ...(!redirectOnly ? {
      mailer_subjects_confirmation: settings.mailer_subjects_confirmation,
      mailer_templates_confirmation_content: template,
    } : {}),
  };
  await request("PATCH", patch);
  const saved = await request("GET");
  for (const [name, value] of Object.entries(patch)) {
    if (saved[name] !== value) throw new Error(`Auth setting did not match after update: ${name}`);
  }
  console.log(redirectOnly
    ? "Verified: hosted vmate app redirect updated. Email template unchanged."
    : "Verified: hosted confirmation template, subject, and vmate app redirect updated.");
}
