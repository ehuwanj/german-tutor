import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

interface ScenarioPromptData {
  scenarioKey: string;
  learnerRole: string;
  tutorRole: string;
  setting: string;
  objectives: Array<{ key: string }>;
  successCriteria: string[];
  targetExpressionKeys: string[];
  feedbackFocusHints: string[];
  opening: { de: string };
  difficultyControls: Record<string, string>;
}

export function createRealtimePromptRenderer(contentRoot: string) {
  const promptPath = resolve(
    contentRoot,
    "prompts",
    "realtime-roleplay.p1.1.md",
  );
  const template = stripFrontmatter(readFileSync(promptPath, "utf8"));
  const scenarios = new Map<string, ScenarioPromptData>();
  for (const filename of readdirSync(resolve(contentRoot, "scenarios"))) {
    if (!filename.endsWith(".json")) continue;
    const scenario = JSON.parse(
      readFileSync(resolve(contentRoot, "scenarios", filename), "utf8"),
    ) as ScenarioPromptData;
    scenarios.set(scenario.scenarioKey, scenario);
  }

  return (scenarioKey: string): string => {
    const scenario = scenarios.get(scenarioKey);
    if (!scenario) throw new Error("realtime_scenario_prompt_not_found");
    const values: Record<string, string> = {
      "scenario.tutorRole": scenario.tutorRole,
      "scenario.setting": scenario.setting,
      "scenario.learnerRole": scenario.learnerRole,
      difficultyDirective:
        scenario.difficultyControls.standard ?? "natural B1 German",
      objectivesTextDe: scenario.successCriteria.join("; "),
      targetExpressionsDe:
        scenario.targetExpressionKeys.join(", ") ||
        "no fixed expression; prioritize the communicative objective",
      feedbackFocusNamesDe: scenario.feedbackFocusHints.join(", "),
      "scenario.openingDe": scenario.opening.de,
    };
    const rendered = template.replace(
      /\{\{([^}]+)\}\}/gu,
      (_match, key: string) => {
        const value = values[key];
        if (!value) throw new Error(`realtime_prompt_value_missing:${key}`);
        return value;
      },
    );
    if (rendered.includes("{{")) throw new Error("realtime_prompt_unresolved");
    return rendered.trim();
  };
}

function stripFrontmatter(value: string): string {
  return value.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, "");
}
