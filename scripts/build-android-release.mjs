import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseEnv } from "node:util";
import { bumpAndroidReleaseVersion } from "./release-version.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cloud = parseEnv(readFileSync(join(root, ".env.cloud"), "utf8"));
for (const name of ["API_BASE_URL", "SUPABASE_URL", "SUPABASE_ANON_KEY"]) {
  if (!cloud[name]) throw new Error(`Missing ${name} in .env.cloud`);
}
for (const name of ["API_BASE_URL", "SUPABASE_URL"]) {
  const url = new URL(cloud[name]);
  if (url.protocol !== "https:" || /^(localhost|127\.|10\.)/.test(url.hostname)) {
    throw new Error(`${name} must be a public HTTPS endpoint`);
  }
}
if (cloud.SUPABASE_ANON_KEY.startsWith("sb_secret_")) {
  throw new Error("SUPABASE_ANON_KEY must be a public client key");
}
if (cloud.SUPABASE_ANON_KEY.split(".").length === 3) {
  const claims = JSON.parse(Buffer.from(cloud.SUPABASE_ANON_KEY.split(".")[1], "base64url"));
  if (claims.role !== "anon") throw new Error("Expected the public anon key");
}

const signingDir = join(root, ".android-signing");
const credentialsPath = join(signingDir, "credentials.json");
const keystore = join(signingDir, "vmate-release.p12");
mkdirSync(signingDir, { recursive: true });
if (!existsSync(credentialsPath)) {
  if (existsSync(keystore)) throw new Error("Existing keystore has no credentials; restore its credentials first");
  writeFileSync(credentialsPath, JSON.stringify({ alias: "vmate", password: randomBytes(32).toString("hex") }), { mode: 0o600 });
}
const signing = JSON.parse(readFileSync(credentialsPath, "utf8"));
const env = { ...process.env };
// Only these public settings may be inlined into the phone's JavaScript bundle.
for (const name of Object.keys(env)) if (name.startsWith("EXPO_PUBLIC_")) delete env[name];
Object.assign(env, {
  NODE_ENV: "production",
  EXPO_NO_DOTENV: "1",
  EXPO_PUBLIC_USE_HTTP_API: "true",
  EXPO_PUBLIC_USE_REALTIME: "true",
  EXPO_PUBLIC_E2E: "false",
  EXPO_PUBLIC_API_URL: cloud.API_BASE_URL,
  EXPO_PUBLIC_SUPABASE_URL: cloud.SUPABASE_URL,
  EXPO_PUBLIC_SUPABASE_ANON_KEY: cloud.SUPABASE_ANON_KEY,
  VMATE_ANDROID_KEYSTORE: keystore,
  VMATE_ANDROID_STORE_PASSWORD: signing.password,
  VMATE_ANDROID_KEY_ALIAS: signing.alias,
  VMATE_ANDROID_KEY_PASSWORD: signing.password,
});
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { env, stdio: "inherit", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed with exit code ${result.status}`);
}
if (!existsSync(keystore)) {
  const keytool = env.JAVA_HOME ? join(env.JAVA_HOME, "bin", process.platform === "win32" ? "keytool.exe" : "keytool") : "keytool";
  run(keytool, ["-genkeypair", "-keystore", keystore, "-storetype", "PKCS12", "-alias", signing.alias,
    "-storepass:env", "VMATE_ANDROID_STORE_PASSWORD", "-keypass:env", "VMATE_ANDROID_KEY_PASSWORD",
    "-keyalg", "RSA", "-keysize", "3072", "-validity", "10000", "-dname", "CN=vmate Android Release", "-noprompt"]);
}
const release = bumpAndroidReleaseVersion(root);
console.log(
  `Building vmate ${release.versionName} (${release.versionCode}) for ${cloud.API_BASE_URL}`,
);
const android = join(root, "apps/mobile/android");
const args = [":app:assembleRelease", "-PreactNativeArchitectures=arm64-v8a,x86_64", "--console=plain"];
if (process.platform === "win32") {
  run(process.env.ComSpec ?? "cmd.exe", ["/d", "/c", "gradlew.bat", ...args], { cwd: android });
} else {
  run("./gradlew", args, { cwd: android });
}
const output = join(root, "dist/android");
mkdirSync(output, { recursive: true });
const builtApk = join(android, "app/build/outputs/apk/release/app-release.apk");
const versionedApk = join(
  output,
  `vmate-${release.versionName}-${release.versionCode}.apk`,
);
copyFileSync(builtApk, versionedApk);
copyFileSync(builtApk, join(output, "vmate-release.apk"));
writeFileSync(
  join(output, "release.json"),
  `${JSON.stringify({ ...release, apk: versionedApk }, null, 2)}\n`,
);
console.log(`APK: ${versionedApk}`);
console.log("Back up .android-signing securely; the same key is required for future app updates.");
