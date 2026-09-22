export interface AndroidReleaseSigning {
  keystore: string;
  alias: string;
  password: string;
}

export function loadAndroidReleaseSigning(
  root: string,
): AndroidReleaseSigning;
