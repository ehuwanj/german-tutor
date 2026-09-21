import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const scenarioDir = path.join(root, 'content', 'scenarios');
const skillsFile = path.join(root, 'content', 'skills', 'skills.v1.json');
const expressionsFile = path.join(root, 'content', 'expressions', 'expressions.v1.json');
const vocabularyPacksFile = path.join(root, 'content', 'scenario-vocabulary.v1.json');

const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const MATCHER_KINDS = ['lexical_any', 'lexical_all', 'lexical_regex', 'semantic'];
const CHECK_TYPES = ['learner_produced', 'tutor_provided', 'either'];
const LAUNCH_DOMAINS = [
  'daily_life',
  'housing',
  'healthcare',
  'administration',
  'workplace',
  'career',
  'social_life',
  'family_children',
];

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
const vocabularyPacks = readJson(vocabularyPacksFile) ?? {};

const skillKeys = new Set();
for (const skill of skills) {
  if (!skill.key) fail('skills.v1.json', 'skill entry missing key');
  else if (skillKeys.has(skill.key)) fail('skills.v1.json', `duplicate skill key ${skill.key}`);
  else skillKeys.add(skill.key);
}

const expressionKeys = new Set();
const expressionByKey = new Map();
for (const expression of expressions) {
  if (!expression.key) fail('expressions.v1.json', 'expression entry missing key');
  else if (expressionKeys.has(expression.key)) fail('expressions.v1.json', `duplicate expression key ${expression.key}`);
  else expressionKeys.add(expression.key);
  if (expression.key) expressionByKey.set(expression.key, expression);
  for (const relatedKey of expression.relatedSkillKeys ?? []) {
    if (!skillKeys.has(relatedKey)) {
      fail('expressions.v1.json', `${expression.key} references unknown skill ${relatedKey}`);
    }
  }
}

const requiredScenarioFields = [
  'scenarioKey', 'version', 'schemaVersion', 'titleDe', 'localizedTitles', 'domain',
  'cefrMin', 'cefrMax', 'estimatedMinutes', 'learnerRole', 'tutorRole', 'setting',
  'objectives', 'successCriteria', 'minMeaningfulSpokenTurns', 'targetSkillKeys',
  'targetExpressionKeys', 'opening', 'difficultyControls', 'allowedHints',
  'completionConditions', 'feedbackFocusHints'
];

const countedScenarioKeys = new Set();
const seenScenarioVersions = new Set();
let scenarioCount = 0;
const coveredDomains = new Set();
const scenarioCountByDomain = new Map();

for (const name of fs.readdirSync(scenarioDir).filter((n) => n.endsWith('.json')).sort()) {
  const where = `scenarios/${name}`;
  const data = readJson(path.join(scenarioDir, name));
  if (!data) continue;
  scenarioCount++;
  coveredDomains.add(data.domain);
  if (!countedScenarioKeys.has(data.scenarioKey)) {
    scenarioCountByDomain.set(data.domain, (scenarioCountByDomain.get(data.domain) ?? 0) + 1);
    countedScenarioKeys.add(data.scenarioKey);
  }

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
    if (!objective.description) fail(where, `objective ${objective.key} missing description`);
    if (typeof objective.localizedText !== 'object' || objective.localizedText === null) {
      fail(where, `objective ${objective.key} missing localizedText`);
    }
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

for (const scenarioKey of countedScenarioKeys) {
  const keys = vocabularyPacks[scenarioKey];
  if (!Array.isArray(keys)) {
    fail('scenario-vocabulary.v1.json', `missing pack for ${scenarioKey}`);
    continue;
  }
  if (keys.length !== 6 || new Set(keys).size !== keys.length) {
    fail('scenario-vocabulary.v1.json', `${scenarioKey} needs 6 unique items`);
    continue;
  }
  const items = keys.map((key) => expressionByKey.get(key));
  if (items.some((item) => !item)) {
    fail('scenario-vocabulary.v1.json', `${scenarioKey} references an unknown item`);
    continue;
  }
  const wordCount = items.filter((item) => ['word', 'collocation'].includes(item.itemType)).length;
  const sentenceCount = items.length - wordCount;
  if (wordCount !== 3 || sentenceCount !== 3) {
    fail('scenario-vocabulary.v1.json', `${scenarioKey} needs 3 words/collocations and 3 sentence patterns`);
  }
  for (const item of items) {
    if (!item.localizedGlosses?.['en-US'] || !item.localizedGlosses?.['zh-CN']) {
      fail('scenario-vocabulary.v1.json', `${scenarioKey}/${item.key} needs en-US and zh-CN glosses`);
    }
  }
}
for (const scenarioKey of Object.keys(vocabularyPacks)) {
  if (!countedScenarioKeys.has(scenarioKey))
    fail('scenario-vocabulary.v1.json', `pack references unknown Scenario ${scenarioKey}`);
}

for (const domain of LAUNCH_DOMAINS) {
  if (!coveredDomains.has(domain)) {
    fail('scenarios', `launch catalog has no Scenario for domain ${domain}`);
  }
  if (scenarioCountByDomain.get(domain) !== 5) {
    fail('scenarios', `launch domain ${domain} must contain exactly 5 Scenarios`);
  }
}

for (const domain of coveredDomains) {
  if (!LAUNCH_DOMAINS.includes(domain)) {
    fail('scenarios', `unexpected domain ${domain}; catalog must use the 8 launch domains`);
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
