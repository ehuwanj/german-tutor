export interface AndroidReleaseVersion {
  versionName: string;
  versionCode: number;
}

export function bumpAndroidReleaseVersion(root?: string): AndroidReleaseVersion;
