import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadAndroidReleaseSigning } from "../../../scripts/android-release-signing.mjs";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function temporaryRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "vmate-release-signing-"));
  roots.push(root);
  return root;
}

describe("loadAndroidReleaseSigning", () => {
  it("refuses to create a replacement identity when signing files are missing", () => {
    const root = temporaryRoot();

    expect(() => loadAndroidReleaseSigning(root)).toThrow(
      "Restore .android-signing from the secure backup",
    );
  });

  it("loads the established release identity", () => {
    const root = temporaryRoot();
    const directory = join(root, ".android-signing");
    mkdirSync(directory);
    writeFileSync(
      join(directory, "credentials.json"),
      JSON.stringify({ alias: "vmate", password: "release-password" }),
    );
    writeFileSync(join(directory, "vmate-release.p12"), "keystore");

    expect(loadAndroidReleaseSigning(root)).toEqual({
      keystore: join(directory, "vmate-release.p12"),
      alias: "vmate",
      password: "release-password",
    });
  });

  it("rejects malformed credentials", () => {
    const root = temporaryRoot();
    const directory = join(root, ".android-signing");
    mkdirSync(directory);
    writeFileSync(join(directory, "credentials.json"), "{}");
    writeFileSync(join(directory, "vmate-release.p12"), "keystore");

    expect(() => loadAndroidReleaseSigning(root)).toThrow(
      "Android release signing credentials are malformed",
    );
  });
});
