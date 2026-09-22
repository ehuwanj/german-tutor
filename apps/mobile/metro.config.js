/* eslint-disable @typescript-eslint/no-require-imports, no-undef -- Metro loads this file as CommonJS. */
const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");

const shortWorkspaceRoot = process.env.VMATE_REPO_ROOT_SHORT
  ? `${process.env.VMATE_REPO_ROOT_SHORT}\\`
  : undefined;
const workspaceRoot =
  process.env.VMATE_REPO_ROOT_LONG ??
  shortWorkspaceRoot ??
  path.resolve(__dirname, "../..");
const projectRoot = process.env.VMATE_REPO_ROOT_LONG
  ? path.join(process.env.VMATE_REPO_ROOT_LONG, "apps", "mobile")
  : shortWorkspaceRoot
  ? path.join(shortWorkspaceRoot, "apps", "mobile")
  : __dirname;
// A Windows release build runs through a temporary drive alias to shorten
// native object paths. Its hoisted Expo Router entry is inside workspaceRoot,
// so Metro must use that same root instead of producing a malformed `V:\\/.`
// entry path. Normal development keeps the app directory as its project root.
const config = getDefaultConfig(projectRoot);
config.projectRoot = projectRoot;

// Resolve every JavaScript dependency from the same ordered module roots.
// Without this, a stale nested install can bundle a second copy of a native
// package and crash at startup while registering its native views.
config.watchFolders = [workspaceRoot];
config.resolver.disableHierarchicalLookup = true;
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];
const routerEntry = path.resolve(
  workspaceRoot,
  "node_modules",
  "expo-router",
  "entry.js",
);
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === "expo-router/entry") {
    return { filePath: routerEntry, type: "sourceFile" };
  }
  const resolution = context.resolveRequest(context, moduleName, platform);
  if (
    resolution?.filePath &&
    shortWorkspaceRoot &&
    process.env.VMATE_REPO_ROOT_LONG &&
    resolution.filePath.toLowerCase().startsWith(shortWorkspaceRoot.toLowerCase())
  ) {
    return {
      ...resolution,
      filePath: path.join(
        process.env.VMATE_REPO_ROOT_LONG,
        resolution.filePath.slice(shortWorkspaceRoot.length),
      ),
    };
  }
  return resolution;
};

module.exports = config;
