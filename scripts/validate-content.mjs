import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const scenarioDir = path.join(root, 'content', 'scenarios');
const skillsFile = path.join(root, 'content', 'skills', 'skills.v1.json');
const expressionsFile = path.join(root, 'content', 'expressions', 'expressions.v1.json');

const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const MATCHER_KINDS = ['lexical_any', 'lexical_all', 'lexical_regex', 'semantic'];
const CHECK_TYPES = ['learner_produced', 'tutor_provided', 'either'];

const errors = [];
const fail = (where, message) => errors.push(`${where}: ${message}`);

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (cause) {
    fail(path.relative(root, file), `unreadable or invalid JSON (${cause.message})`);
    return null;
  }
};

const skills = readJson(skillsFile) ?? [];
const expressions = readJson(expressionsFile) ?? [];

const skillKeys = new Set();
for (const skill of skills) {
  if (!skill.key) fail('skills.v1.json', 'skill entry missing key');
  else if (skillKeys.has(skill.key)) fail('skills.v1.json', `duplicate skill key ${skill.key}`);
  else skillKeys.add(skill.key);
}

const expressionKeys = new Set();
for (const expression of expressions) {
  if (!expression.key) fail('expressions.v1.json', 'expression entry missing key');
  else if (expressionKeys.has(expression.key)) fail('expressions.v1.json', `duplicate expression key ${expression.key}`);
  else expressionKeys.add(expression.key);
  for (const relatedKey of expression.relatedSkillKeys ?? []) {
    if (!skillKeys.has(relatedKey)) {
      fail('expressions.v1.json', `${expression.key} references unknown skill ${relatedKey}`);
    }
  }
}

const requiredScenarioFields = [
  'scenarioKey', 'version', 'schemaVersion', 'titleDe', 'titleZh', 'domain',
  'cefrMin', 'cefrMax', 'estimatedMinutes', 'learnerRole', 'tutorRole', 'setting',
  'objectives', 'successCriteria', 'minMeaningfulSpokenTurns', 'targetSkillKeys',
  'targetExpressionKeys', 'opening', 'difficultyControls', 'allowedHints',
  'completionConditions', 'feedbackFocusHints'
];

const seenScenarioVersions = new Set();
let scenarioCount = 0;

for (const name of fs.readdirSync(scenarioDir).filter((n) => n.endsWith('.json')).sort()) {
  const where = `scenarios/${name}`;
  const data = readJson(path.join(scenarioDir, name));
  if (!data) continue;
  scenarioCount++;

  for (const field of requiredScenarioFields) {
    if (!(field in data)) fail(where, `missing ${field}`);
  }

  const expectedName = `${data.scenarioKey}.v${data.version}.json`;
  if (name !== expectedName) fail(where, `filename should be ${expectedName}`);

  const versionId = `${data.scenarioKey}@${data.version}`;
  if (seenScenarioVersions.has(versionId)) fail(where, `duplicate scenario version ${versionId}`);
  seenScenarioVersions.add(versionId);

  // Launch wedge: decision backlog §2 fixes the first band at B1 → B2.
  if (!CEFR.includes(data.cefrMin) || !CEFR.includes(data.cefrMax)) {
    fail(where, 'cefrMin/cefrMax must be a CEFR band');
  } else {
    if (CEFR.indexOf(data.cefrMin) > CEFR.indexOf(data.cefrMax)) fail(where, 'cefrMin is above cefrMax');
    if (CEFR.indexOf(data.cefrMin) < CEFR.indexOf('B1')) {
      fail(where, `cefrMin ${data.cefrMin} is below the decided B1 → B2 launch wedge`);
    }
  }

  if (!(data.minMeaningfulSpokenTurns >= 3)) fail(where, 'minMeaningfulSpokenTurns must be at least 3');

  for (const skillKey of data.targetSkillKeys ?? []) {
    if (!skillKeys.has(skillKey)) fail(where, `unknown target skill ${skillKey}`);
  }
  for (const expressionKey of data.targetExpressionKeys ?? []) {
    if (!expressionKeys.has(expressionKey)) fail(where, `unknown target expression ${expressionKey}`);
  }
  for (const skillKey of data.feedbackFocusHints ?? []) {
    if (!skillKeys.has(skillKey)) fail(where, `unknown feedback focus skill ${skillKey}`);
  }

  const objectiveKeys = new Set();
  for (const objective of data.objectives ?? []) {
    if (typeof objective !== 'object' || objective === null) {
      fail(where, 'objectives must be objects with key/required/checks');
      continue;
    }
    if (!objective.key) fail(where, 'objective missing key');
    else if (objectiveKeys.has(objective.key)) fail(where, `duplicate objective key ${objective.key}`);
    else objectiveKeys.add(objective.key);
    if (typeof objective.required !== 'boolean') fail(where, `objective ${objective.key} missing required flag`);
    if (!Array.isArray(objective.checks) || objective.checks.length === 0) {
      fail(where, `objective ${objective.key} needs at least one completion check`);
    }
    for (const check of objective.checks ?? []) {
      if (!check.checkKey) fail(where, `objective ${objective.key} has a check without checkKey`);
      if (!CHECK_TYPES.includes(check.type)) {
        fail(where, `check ${check.checkKey} type must be one of ${CHECK_TYPES.join(', ')}`);
      }
      const kind = check.matcher?.kind;
      if (!MATCHER_KINDS.includes(kind)) {
        fail(where, `check ${check.checkKey} matcher.kind must be one of ${MATCHER_KINDS.join(', ')}`);
      }
      if (kind === 'semantic' && !check.matcher.description) {
        fail(where, `semantic check ${check.checkKey} needs a description`);
      }
      if (kind && kind !== 'semantic' && !(check.matcher.patterns?.length > 0)) {
        fail(where, `lexical check ${check.checkKey} needs patterns`);
      }
      if (kind === 'lexical_regex') {
        for (const pattern of check.matcher.patterns ?? []) {
          try {
            new RegExp(pattern, 'iu');
          } catch (cause) {
            fail(where, `check ${check.checkKey} has invalid regex ${pattern} (${cause.message})`);
          }
        }
      }
    }
  }

  const completion = data.completionConditions ?? {};
  if (completion.minMeaningfulSpokenTurns !== data.minMeaningfulSpokenTurns) {
    fail(where, 'completionConditions.minMeaningfulSpokenTurns must match minMeaningfulSpokenTurns');
  }
  for (const objectiveKey of completion.requiredObjectiveKeys ?? []) {
    if (!objectiveKeys.has(objectiveKey)) fail(where, `completion requires unknown objective ${objectiveKey}`);
  }
  for (const objective of data.objectives ?? []) {
    if (objective.required && !(completion.requiredObjectiveKeys ?? []).includes(objective.key)) {
      fail(where, `objective ${objective.key} is required but absent from completionConditions`);
    }
  }
  if (!(completion.maxDurationSeconds > 0)) fail(where, 'completionConditions.maxDurationSeconds must be positive');

  const hints = data.allowedHints ?? {};
  if (![0, 1, 2, 3].includes(hints.maxLevel)) fail(where, 'allowedHints.maxLevel must be 0–3');
  if (!data.opening?.de) fail(where, 'opening.de is required');
  for (const mode of ['easy', 'standard', 'hard']) {
    if (!data.difficultyControls?.[mode]) fail(where, `difficultyControls.${mode} is required`);
  }
}

if (errors.length > 0) {
  console.error(`Content validation failed with ${errors.length} problem(s):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log(
  `Validated ${scenarioCount} scenario definitions, ${skillKeys.size} skills, ${expressionKeys.size} expressions.`
);
