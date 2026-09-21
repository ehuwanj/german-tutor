import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export function bumpAndroidReleaseVersion(root = repositoryRoot) {
  const appJsonPath = join(root, "apps/mobile/app.json");
  const gradlePath = join(root, "apps/mobile/android/app/build.gradle");
  const appJson = readFileSync(appJsonPath, "utf8");
  const appConfig = JSON.parse(appJson);
  const gradle = readFileSync(gradlePath, "utf8");
  const versionNameMatch = gradle.match(/versionName\s+"(\d+\.\d+\.\d+)"/u);
  const versionCodeMatch = gradle.match(/versionCode\s+(\d+)/u);
  const appVersion = appConfig.expo?.version;
  if (!versionNameMatch || !versionCodeMatch || typeof appVersion !== "string")
    throw new Error("Android release version is missing or malformed");
  const parts = appVersion.split(".").map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isSafeInteger(part)))
    throw new Error(`Unsupported semantic version: ${appVersion}`);
  if (versionNameMatch[1] !== appVersion)
    throw new Error(
      `Version mismatch: app.json=${appVersion}, build.gradle=${versionNameMatch[1]}`,
    );

  parts[2] += 1;
  const versionName = parts.join(".");
  const versionCode = Number(versionCodeMatch[1]) + 1;
  if (!Number.isSafeInteger(versionCode)) throw new Error("Invalid versionCode");

  const updatedAppJson = appJson.replace(
    /("version"\s*:\s*")\d+\.\d+\.\d+(")/u,
    `$1${versionName}$2`,
  );
  if (updatedAppJson === appJson)
    throw new Error("Android release version is missing or malformed");
  writeFileSync(appJsonPath, updatedAppJson);
  writeFileSync(
    gradlePath,
    gradle
      .replace(/versionCode\s+\d+/u, `versionCode ${versionCode}`)
      .replace(/versionName\s+"\d+\.\d+\.\d+"/u, `versionName "${versionName}"`),
  );
  return { versionName, versionCode };
}
