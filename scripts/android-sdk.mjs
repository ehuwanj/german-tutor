import { existsSync } from "node:fs";
import { join } from "node:path";

export function resolveAndroidSdk(environment, pathExists = existsSync) {
  const candidates = [
    environment.ANDROID_HOME,
    environment.ANDROID_SDK_ROOT,
    environment.LOCALAPPDATA
      ? join(environment.LOCALAPPDATA, "Android", "Sdk")
      : undefined,
  ].filter((value) => typeof value === "string" && value.length > 0);
  const sdk = candidates.find((candidate) =>
    pathExists(join(candidate, "platform-tools")),
  );
  if (!sdk) {
    throw new Error(
      "Android SDK location not found. Set ANDROID_HOME or install the SDK in the standard user location.",
    );
  }
  return sdk;
}
