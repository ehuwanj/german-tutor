import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function loadAndroidReleaseSigning(root) {
  const signingDirectory = join(root, ".android-signing");
  const credentialsPath = join(signingDirectory, "credentials.json");
  const keystore = join(signingDirectory, "vmate-release.p12");
  if (!existsSync(credentialsPath) || !existsSync(keystore)) {
    throw new Error(
      "Android release signing material is missing. Restore .android-signing from the secure backup; never create a new key for an existing app.",
    );
  }

  const credentials = JSON.parse(readFileSync(credentialsPath, "utf8"));
  if (
    typeof credentials.alias !== "string" ||
    !credentials.alias ||
    typeof credentials.password !== "string" ||
    !credentials.password
  ) {
    throw new Error("Android release signing credentials are malformed");
  }
  return { keystore, alias: credentials.alias, password: credentials.password };
}
