import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);

describe("Metro release configuration", () => {
  it("uses one deterministic dependency search path for the monorepo", () => {
    const projectRoot = resolve(import.meta.dirname, "..");
    const workspaceRoot = resolve(projectRoot, "../..");
    const config = require("../metro.config.js") as {
      watchFolders: string[];
      resolver: {
        disableHierarchicalLookup: boolean;
        nodeModulesPaths: string[];
        resolveRequest: (
          context: { resolveRequest: (...args: unknown[]) => unknown },
          moduleName: string,
          platform: string,
        ) => unknown;
      };
    };

    expect(config.watchFolders).toEqual([workspaceRoot]);
    expect(config.resolver.disableHierarchicalLookup).toBe(true);
    expect(config.resolver.nodeModulesPaths).toEqual([
      resolve(projectRoot, "node_modules"),
      resolve(workspaceRoot, "node_modules"),
    ]);
    expect(
      config.resolver.resolveRequest(
        { resolveRequest: () => undefined },
        "expo-router/entry",
        "android",
      ),
    ).toEqual({
      filePath: resolve(workspaceRoot, "node_modules/expo-router/entry.js"),
      type: "sourceFile",
    });
  });

  it("uses the short Windows drive for Metro and hoisted dependencies", () => {
    const modulePath = require.resolve("../metro.config.js");
    const previous = process.env.VMATE_REPO_ROOT_SHORT;
    process.env.VMATE_REPO_ROOT_SHORT = "V:";
    delete require.cache[modulePath];

    try {
      const config = require(modulePath) as {
        projectRoot: string;
        watchFolders: string[];
        resolver: {
          nodeModulesPaths: string[];
          resolveRequest: (
            context: { resolveRequest: (...args: unknown[]) => unknown },
            moduleName: string,
            platform: string,
          ) => unknown;
        };
      };

      expect(config.projectRoot).toBe("V:\\apps\\mobile");
      expect(config.watchFolders).toEqual(["V:\\"]);
      expect(config.resolver.nodeModulesPaths).toEqual([
        "V:\\apps\\mobile\\node_modules",
        "V:\\node_modules",
      ]);
      expect(
        config.resolver.resolveRequest(
          { resolveRequest: () => undefined },
          "expo-router/entry",
          "android",
        ),
      ).toEqual({
        filePath: "V:\\node_modules\\expo-router\\entry.js",
        type: "sourceFile",
      });
    } finally {
      if (previous === undefined) delete process.env.VMATE_REPO_ROOT_SHORT;
      else process.env.VMATE_REPO_ROOT_SHORT = previous;
      delete require.cache[modulePath];
    }
  });

  it("prefers the real repository path during a subst-drive release build", () => {
    const modulePath = require.resolve("../metro.config.js");
    const previousShort = process.env.VMATE_REPO_ROOT_SHORT;
    const previousLong = process.env.VMATE_REPO_ROOT_LONG;
    process.env.VMATE_REPO_ROOT_SHORT = "V:";
    process.env.VMATE_REPO_ROOT_LONG = "D:\\work\\vmate";
    delete require.cache[modulePath];

    try {
      const config = require(modulePath) as {
        projectRoot: string;
        watchFolders: string[];
        resolver: {
          resolveRequest: (
            context: { resolveRequest: (...args: unknown[]) => unknown },
            moduleName: string,
            platform: string,
          ) => unknown;
        };
      };
      expect(config.projectRoot).toBe("D:\\work\\vmate\\apps\\mobile");
      expect(config.watchFolders).toEqual(["D:\\work\\vmate"]);
      expect(
        config.resolver.resolveRequest(
          {
            resolveRequest: () => ({
              filePath: "V:\\node_modules\\expo\\virtual\\streams.js",
              type: "sourceFile",
            }),
          },
          "expo/virtual/streams",
          "android",
        ),
      ).toEqual({
        filePath: "D:\\work\\vmate\\node_modules\\expo\\virtual\\streams.js",
        type: "sourceFile",
      });
    } finally {
      if (previousShort === undefined) delete process.env.VMATE_REPO_ROOT_SHORT;
      else process.env.VMATE_REPO_ROOT_SHORT = previousShort;
      if (previousLong === undefined) delete process.env.VMATE_REPO_ROOT_LONG;
      else process.env.VMATE_REPO_ROOT_LONG = previousLong;
      delete require.cache[modulePath];
    }
  });
});
