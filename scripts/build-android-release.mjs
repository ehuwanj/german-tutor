import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseEnv } from "node:util";
import { loadAndroidReleaseSigning } from "./android-release-signing.mjs";
import { resolveAndroidSdk } from "./android-sdk.mjs";
import { bumpAndroidReleaseVersion } from "./release-version.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const bundledWindowsJavaHome = join(root, ".tools", "temurin18ga", "jdk-18+36");
const bundledWindowsJava17Home = join(root, ".tools", "temurin17", "jdk-17.0.3+7");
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

const signing = loadAndroidReleaseSigning(root);
const env = { ...process.env };
const androidSdk = resolveAndroidSdk(env);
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
  VMATE_ANDROID_KEYSTORE: signing.keystore,
  VMATE_ANDROID_STORE_PASSWORD: signing.password,
  VMATE_ANDROID_KEY_ALIAS: signing.alias,
  VMATE_ANDROID_KEY_PASSWORD: signing.password,
  ANDROID_HOME: androidSdk,
  ANDROID_SDK_ROOT: androidSdk,
});
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { env, stdio: "inherit", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed with exit code ${result.status}`);
}
const android = join(root, "apps/mobile/android");
const appJsonPath = join(root, "apps/mobile/app.json");
const gradlePath = join(android, "app/build.gradle");
const originalAppJson = readFileSync(appJsonPath, "utf8");
const originalGradle = readFileSync(gradlePath, "utf8");
const release = bumpAndroidReleaseVersion(root);
console.log(
  `Building vmate ${release.versionName} (${release.versionCode}) for ${cloud.API_BASE_URL}`,
);
const args = [
  ":app:assembleRelease",
  "-PreactNativeArchitectures=arm64-v8a,x86_64",
  "--console=plain",
];
let windowsBuildDrive;
try {
  if (process.platform === "win32") {
    // React Native's generated C++ object names include absolute source paths.
    // Building through a temporary drive alias keeps them below Ninja's legacy
    // 260-character limit even when this repository has a long checkout path.
    windowsBuildDrive = ["V:", "W:", "X:", "Y:", "Z:"].find(
      (drive) => !existsSync(`${drive}\\`),
    );
    if (!windowsBuildDrive) {
      throw new Error("No free drive letter is available for the short Windows build path");
    }
    run("subst", [windowsBuildDrive, root]);
    const shortAndroid = `${windowsBuildDrive}\\apps\\mobile\\android`;
    env.VMATE_REPO_ROOT_LONG = root;
    const javaHome = env.VMATE_JAVA_HOME || env.JAVA_HOME ||
      (existsSync(join(bundledWindowsJavaHome, "bin", "java.exe"))
        ? bundledWindowsJavaHome
        : undefined);
    if (!javaHome) {
      throw new Error(
        "Set VMATE_JAVA_HOME or JAVA_HOME to a JDK that can run Gradle on Windows",
      );
    }
    const java = join(javaHome, "bin", "java.exe");
    if (!existsSync(java)) throw new Error(`Java executable not found: ${java}`);
    env.JAVA_HOME = javaHome;
    env.VMATE_JAVA_COMPILE_HOME = bundledWindowsJava17Home;
    const javaInstallations = existsSync(
      join(bundledWindowsJava17Home, "bin", "java.exe"),
    )
      ? `${javaHome},${bundledWindowsJava17Home}`
      : javaHome;
    const runGradle = (gradleAndroid, gradleArgs) => run(java, [
      "-XX:MaxMetaspaceSize=1024m",
      "-Xmx4096m",
      "-Dfile.encoding=UTF-8",
      "-Duser.country=DE",
      "-Duser.language=de",
      "-Duser.variant=",
      "-Dorg.gradle.internal.instrumentation.agent=false",
      "-Dorg.gradle.java.installations.auto-detect=false",
      "-Dorg.gradle.java.installations.auto-download=false",
      `-Dorg.gradle.java.installations.paths=${javaInstallations}`,
      `-Dorg.gradle.java.home=${javaHome}`,
      "-Dorg.gradle.appname=gradlew",
      "-jar",
      `${gradleAndroid}\\gradle\\wrapper\\gradle-wrapper.jar`,
      "-Porg.gradle.java.installations.auto-detect=false",
      "-Porg.gradle.java.installations.auto-download=false",
      `-Porg.gradle.java.installations.paths=${javaInstallations}`,
      ...gradleArgs,
      "--max-workers=2",
      "--no-daemon",
    ], { cwd: gradleAndroid });
    // Launch Gradle in this JVM instead of forking a daemon. Some restricted
    // Windows hosts deny the daemon's loopback socket even though Java itself
    // and the Android toolchain are available.
    runGradle(android, [
      ":app:createBundleReleaseJsAndAssets",
      "--console=plain",
    ]);
    env.VMATE_CXX_BUILD_DIR = `${windowsBuildDrive}\\.cxx`;
    env.VMATE_REPO_ROOT_SHORT = windowsBuildDrive;
    env.VMATE_SKIP_ANDROID_BUNDLE = "true";
    // Autolinking records absolute dependency paths. Remove output generated
    // through the long checkout path so every native path uses the short root.
    rmSync(join(android, "build/generated/autolinking"), {
      recursive: true,
      force: true,
    });
    runGradle(shortAndroid, args);
  } else {
    run("./gradlew", args, { cwd: android });
  }
} catch (error) {
  writeFileSync(appJsonPath, originalAppJson);
  writeFileSync(gradlePath, originalGradle);
  throw error;
} finally {
  if (windowsBuildDrive) {
    const unmap = spawnSync("subst", [windowsBuildDrive, "/d"], { stdio: "inherit" });
    if (unmap.error) console.warn(`Could not remove ${windowsBuildDrive}: ${unmap.error.message}`);
  }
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
