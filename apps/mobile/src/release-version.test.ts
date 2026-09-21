import { afterEach, describe, expect, it } from "vitest";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bumpAndroidReleaseVersion } from "../../../scripts/release-version.mjs";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function fixture(appJson: string, gradle: string): string {
  const root = mkdtempSync(join(tmpdir(), "vmate-release-version-"));
  roots.push(root);
  const appDirectory = join(root, "apps", "mobile");
  const androidDirectory = join(appDirectory, "android", "app");
  mkdirSync(androidDirectory, { recursive: true });
  writeFileSync(join(appDirectory, "app.json"), appJson);
  writeFileSync(join(androidDirectory, "build.gradle"), gradle);
  return root;
}

describe("bumpAndroidReleaseVersion", () => {
  it("increments both versions without reformatting app.json", () => {
    const appJson = `{
  "expo": {
    "version": "1.2.3",
    "plugins": ["one", "two"]
  }
}
`;
    const root = fixture(
      appJson,
      'defaultConfig {\n    versionCode 41\n    versionName "1.2.3"\n}\n',
    );

    expect(bumpAndroidReleaseVersion(root)).toEqual({
      versionName: "1.2.4",
      versionCode: 42,
    });
    expect(readFileSync(join(root, "apps/mobile/app.json"), "utf8")).toBe(
      appJson.replace("1.2.3", "1.2.4"),
    );
    expect(
      readFileSync(join(root, "apps/mobile/android/app/build.gradle"), "utf8"),
    ).toContain('versionCode 42\n    versionName "1.2.4"');
  });

  it("rejects mismatched app and Android versions without writing", () => {
    const appJson = '{"expo":{"version":"1.2.3"}}\n';
    const gradle = 'versionCode 4\nversionName "1.2.2"\n';
    const root = fixture(appJson, gradle);

    expect(() => bumpAndroidReleaseVersion(root)).toThrow("Version mismatch");
    expect(readFileSync(join(root, "apps/mobile/app.json"), "utf8")).toBe(
      appJson,
    );
    expect(
      readFileSync(join(root, "apps/mobile/android/app/build.gradle"), "utf8"),
    ).toBe(gradle);
  });

  it("rejects malformed semantic versions", () => {
    const root = fixture(
      '{"expo":{"version":"next"}}\n',
      'versionCode 4\nversionName "1.2.3"\n',
    );

    expect(() => bumpAndroidReleaseVersion(root)).toThrow(
      "Unsupported semantic version: next",
    );
  });
});
