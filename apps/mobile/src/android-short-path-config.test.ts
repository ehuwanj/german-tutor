import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../../..");

describe("Android Windows release path configuration", () => {
  it("uses one short drive root for Gradle, autolinking, and CMake", () => {
    const releaseScript = readFileSync(
      resolve(root, "scripts/build-android-release.mjs"),
      "utf8",
    );
    const settings = readFileSync(
      resolve(root, "apps/mobile/android/settings.gradle"),
      "utf8",
    );
    const appGradle = readFileSync(
      resolve(root, "apps/mobile/android/app/build.gradle"),
      "utf8",
    );
    const rootGradle = readFileSync(
      resolve(root, "apps/mobile/android/build.gradle"),
      "utf8",
    );
    const entry = readFileSync(resolve(root, "apps/mobile/index.js"), "utf8");

    expect(releaseScript).toContain("VMATE_REPO_ROOT_SHORT");
    expect(releaseScript).toContain("VMATE_CXX_BUILD_DIR");
    expect(releaseScript).toContain(
      "-Dorg.gradle.java.installations.auto-detect=false",
    );
    expect(releaseScript).toContain("-Dorg.gradle.java.home=");
    expect(releaseScript).toContain("VMATE_JAVA_HOME");
    expect(settings).toContain("VMATE_REPO_ROOT_SHORT");
    expect(settings).toContain("autolinkingFile.text");
    expect(appGradle).toContain('arguments "-DCMAKE_OBJECT_PATH_MAX=128"');
    expect(appGradle).toContain('entryFile = new File(projectRoot, "index.js")');
    expect(appGradle).toContain('System.getenv("VMATE_REPO_ROOT_LONG")');
    expect(appGradle).toContain('cliFile = new File(repoRoot, "node_modules/@expo/cli');
    expect(appGradle).toContain('System.getenv("VMATE_SKIP_ANDROID_BUNDLE")');
    expect(releaseScript).toContain(":app:createBundleReleaseJsAndAssets");
    expect(releaseScript).toContain('VMATE_SKIP_ANDROID_BUNDLE = "true"');
    expect(rootGradle).toContain("options.fork = true");
    expect(rootGradle).toContain('System.getenv("VMATE_JAVA_COMPILE_HOME")');
    expect(rootGradle).toContain('new File(javaHome, "bin/javac.exe")');
    expect(entry).toContain('import "expo-router/entry"');
  });
});
