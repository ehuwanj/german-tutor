import { describe, expect, it, vi } from "vitest";
import { join } from "node:path";
import { resolveAndroidSdk } from "../../../scripts/android-sdk.mjs";

describe("resolveAndroidSdk", () => {
  it("prefers an explicitly configured Android SDK", () => {
    const exists = vi.fn(
      (path: string) => path === join("D:/sdk", "platform-tools"),
    );

    expect(
      resolveAndroidSdk(
        { ANDROID_HOME: "D:/sdk", LOCALAPPDATA: "C:/Users/test/AppData/Local" },
        exists,
      ),
    ).toBe("D:/sdk");
  });

  it("discovers the standard Windows user SDK location", () => {
    const expected = join("C:/Users/test/AppData/Local", "Android", "Sdk");

    expect(
      resolveAndroidSdk(
        { LOCALAPPDATA: "C:/Users/test/AppData/Local" },
        (path) => path === join(expected, "platform-tools"),
      ),
    ).toBe(expected);
  });

  it("fails before Gradle when no Android SDK exists", () => {
    expect(() =>
      resolveAndroidSdk({ LOCALAPPDATA: "C:/missing" }, () => false),
    ).toThrow("Android SDK location not found");
  });
});
