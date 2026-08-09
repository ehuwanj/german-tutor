import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { generateOpenApiDocument, stableJson } from "../src/openapi.js";

const target = resolve(import.meta.dirname, "../openapi.json");
const generated = stableJson(generateOpenApiDocument());
if (process.argv.includes("--check")) {
  const current = readFileSync(target, "utf8");
  if (current !== generated) {
    console.error("OpenAPI artifact is stale. Run npm run generate:openapi.");
    process.exit(1);
  }
} else {
  writeFileSync(target, generated, "utf8");
  console.log(`Wrote ${target}`);
}
