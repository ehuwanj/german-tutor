import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const directory = resolve(root, "content/prompts");
const lockPath = resolve(directory, "prompt-lock.json");
const write = process.argv.includes("--write");

/**
 * Schema names come from the exported list rather than a regex over the source, so
 * a formatting change in schemas.ts cannot silently break prompt validation.
 */
const schemaNames = new Set(
  (
    await import(
      new URL("../packages/contracts/src/schemas.ts", import.meta.url).href
    ).catch(() => null)
  )?.CONTRACT_SCHEMA_NAMES ?? readSchemaNamesFromSource(),
);

function readSchemaNamesFromSource() {
  // Fallback for environments without a TypeScript loader: the build step is not
  // guaranteed to have run before validation.
  const source = readFileSync(
    resolve(root, "packages/contracts/src/schemas.ts"),
    "utf8",
  );
  const listed = /CONTRACT_SCHEMA_NAMES = Object\.freeze\(\[([\s\S]*?)\] as const\)/u
    .exec(source)?.[1];
  if (listed === undefined) {
    throw new Error("CONTRACT_SCHEMA_NAMES not found in schemas.ts");
  }
  return [...listed.matchAll(/"([A-Za-z0-9]+)"/gu)].map((match) => match[1]);
}

const required = [
  "promptKey",
  "promptVersion",
  "outputSchemaName",
  "outputSchemaVersion",
  "defaultModelId",
  "maxOutputTokens",
  "temperature",
  "changelog",
];

const supplied = {
  "realtime-roleplay": [
    "scenario.tutorRole",
    "scenario.setting",
    "scenario.learnerRole",
    "difficultyDirective",
    "objectivesTextDe",
    "targetExpressionsDe",
    "feedbackFocusNamesDe",
    "scenario.openingDe",
  ],
  "session-analysis": [
    "scenarioBlock",
    "pendingChecksBlock",
    "targetsBlock",
    "transcriptBlock",
    "allowedErrorCategories",
  ],
  "retry-assessment": [
    "retryUtteranceBlock",
    "expectedElementsBlock",
    "retryTaskBlock",
  ],
  "baseline-assessment": ["baselineTranscriptBlock", "selfReportedCefr"],
  "expression-normalization": [
    "expressionCandidate",
    "canonicalCandidatesBlock",
  ],
};

const secretPattern =
  /(sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|-----BEGIN [A-Z ]+PRIVATE KEY-----)/u;

const errors = [];
const seen = new Set();
const hashes = {};

for (const filename of readdirSync(directory)
  .filter((name) => name.endsWith(".md"))
  .sort()) {
  const text = readFileSync(resolve(directory, filename), "utf8");
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/u.exec(text);
  if (!match) {
    errors.push(`${filename}: missing YAML front matter`);
    continue;
  }
  const metadata = Object.fromEntries(
    (match[1] ?? "")
      .split(/\r?\n/u)
      .filter(Boolean)
      .map((line) => {
        const colon = line.indexOf(":");
        return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
      }),
  );
  for (const key of required) {
    if (!metadata[key]) errors.push(`${filename}: missing ${key}`);
  }
  if (!/^p\d+\.\d+$/u.test(metadata.promptVersion ?? "")) {
    errors.push(`${filename}: invalid promptVersion`);
  }
  if (!schemaNames.has(metadata.outputSchemaName ?? "")) {
    errors.push(`${filename}: unknown output schema`);
  }
  const expectedName = `${metadata.promptKey}.${metadata.promptVersion}.md`;
  if (filename !== expectedName) {
    errors.push(`${filename}: filename should be ${expectedName}`);
  }
  const registryKey = `${metadata.promptKey}:${metadata.promptVersion}`;
  if (seen.has(registryKey)) errors.push(`${filename}: duplicate prompt version`);
  seen.add(registryKey);

  const placeholders = [...(match[2] ?? "").matchAll(/\{\{([^}]+)\}\}/gu)].map(
    (item) => item[1],
  );
  const allowed = new Set(supplied[metadata.promptKey] ?? []);
  const encountered = new Set(placeholders);
  for (const placeholder of placeholders) {
    if (!allowed.has(placeholder)) {
      errors.push(`${filename}: unsupplied placeholder ${placeholder}`);
    }
  }
  for (const placeholder of allowed) {
    if (!encountered.has(placeholder)) {
      errors.push(`${filename}: missing required placeholder ${placeholder}`);
    }
  }
  if (secretPattern.test(text)) errors.push(`${filename}: secret-shaped value`);

  hashes[registryKey] = createHash("sha256").update(text).digest("hex");
}

/**
 * docs/14 §1 — "a prompt version is immutable once merged". Metadata checks alone
 * cannot enforce that; without a content hash, editing a merged p1.0 in place
 * passes silently and every stored `promptVersion` becomes a lie.
 */
if (write) {
  writeFileSync(lockPath, `${JSON.stringify(hashes, null, 2)}\n`, "utf8");
  console.log(`Wrote ${lockPath}`);
} else if (!existsSync(lockPath)) {
  errors.push(
    "content/prompts/prompt-lock.json is missing. Run npm run lock:prompts.",
  );
} else {
  const locked = JSON.parse(readFileSync(lockPath, "utf8"));
  for (const [key, hash] of Object.entries(hashes)) {
    if (locked[key] === undefined) {
      errors.push(`${key}: not in prompt-lock.json. Run npm run lock:prompts.`);
    } else if (locked[key] !== hash) {
      errors.push(
        `${key}: content changed after merge. A merged prompt version is immutable — ship a new version instead.`,
      );
    }
  }
  for (const key of Object.keys(locked)) {
    if (hashes[key] === undefined) {
      errors.push(`${key}: locked prompt version was deleted.`);
    }
  }
}

if (errors.length > 0) {
  for (const error of errors) console.error(error);
  process.exit(1);
}
console.log(
  `Validated ${seen.size} immutable prompt definitions against prompt-lock.json.`,
);
