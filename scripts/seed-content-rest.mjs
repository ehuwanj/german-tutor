import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const baseUrl = process.env.SUPABASE_URL?.replace(/\/$/u, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const activateAll = process.argv.includes('--activate-all');
const activeKeys = new Set(
  activateAll
    ? []
    : (process.env.CONTENT_ACTIVE_SCENARIOS ?? '')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean),
);
if (!baseUrl || !key) {
  console.error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  process.exit(2);
}

const headers = { apikey: key, 'Content-Type': 'application/json' };
if (!key.startsWith('sb_secret_')) headers.Authorization = `Bearer ${key}`;
const request = async (pathname, init = {}) => {
  const response = await fetch(`${baseUrl}/rest/v1/${pathname}`, {
    ...init,
    headers: { ...headers, ...init.headers },
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${init.method ?? 'GET'} ${pathname}: ${response.status} ${text}`);
  }
  return text ? JSON.parse(text) : null;
};
const readJson = (relativePath) =>
  JSON.parse(fs.readFileSync(path.join(root, relativePath), 'utf8'));
const normalize = (lemma) =>
  lemma
    .normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .toLocaleLowerCase('de-DE')
    .replace(/[^\p{Letter}\p{Number}]+/gu, ' ')
    .trim();
const hash = (value) =>
  crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

const skills = readJson('content/skills/skills.v1.json');
const expressions = readJson('content/expressions/expressions.v1.json');
const scenarios = fs
  .readdirSync(path.join(root, 'content', 'scenarios'))
  .filter((name) => name.endsWith('.json'))
  .sort()
  .map((name) => ({
    name,
    value: readJson(path.join('content', 'scenarios', name)),
  }));

// Retire definitions removed from the authored catalog without deleting rows
// that may be referenced by historical ScenarioSessions.
await request('scenario_definitions?is_active=eq.true', {
  method: 'PATCH',
  headers: { Prefer: 'return=minimal' },
  body: JSON.stringify({ is_active: false }),
});

await request('skill_definitions?on_conflict=key', {
  method: 'POST',
  headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
  body: JSON.stringify(
    skills.map((skill) => ({
      key: skill.key,
      category: skill.category,
      name_de: skill.nameDe,
      localized_names: skill.localizedNames,
      cefr_min: skill.cefrMin ?? null,
      cefr_max: skill.cefrMax ?? null,
    })),
  ),
});
await request('vocabulary_items?on_conflict=key', {
  method: 'POST',
  headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
  body: JSON.stringify(
    expressions.map((expression) => ({
      key: expression.key,
      lemma: expression.lemma,
      normalized_key: normalize(expression.lemma),
      item_type: expression.itemType,
      cefr_level: expression.cefrLevel ?? null,
      localized_glosses: expression.localizedGlosses,
      domains: expression.domains ?? [],
    })),
  ),
});

const skillRows = await request('skill_definitions?select=id,key');
const vocabularyRows = await request('vocabulary_items?select=id,key');
const skillId = new Map(skillRows.map((row) => [row.key, row.id]));
const vocabularyId = new Map(vocabularyRows.map((row) => [row.key, row.id]));
const resolveIds = (name, keys, source) =>
  keys.map((itemKey) => {
    const id = source.get(itemKey);
    if (!id) throw new Error(`${name} references unknown key ${itemKey}`);
    return id;
  });

const latestVersions = new Map();
for (const { value } of scenarios) latestVersions.set(value.scenarioKey, Math.max(latestVersions.get(value.scenarioKey) ?? 0, value.version));

for (const { name, value: scenario } of scenarios) {
  const contentHash = hash(scenario);
  const filter = `scenario_key=eq.${encodeURIComponent(scenario.scenarioKey)}&version=eq.${scenario.version}`;
  const existing = await request(`scenario_definitions?select=id,content_hash&${filter}`);
  if (existing[0] && existing[0].content_hash !== contentHash) {
    throw new Error(
      `${name} changes published ${scenario.scenarioKey}@${scenario.version}; create a new version`,
    );
  }
  const isActive = scenario.version === latestVersions.get(scenario.scenarioKey) && (activateAll || activeKeys.has(scenario.scenarioKey));
  if (existing[0]) {
    await request(`scenario_definitions?${filter}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ is_active: isActive }),
    });
    continue;
  }
  await request('scenario_definitions', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      scenario_key: scenario.scenarioKey,
      version: scenario.version,
      schema_version: scenario.schemaVersion,
      content_hash: contentHash,
      title_de: scenario.titleDe,
      localized_titles: scenario.localizedTitles,
      domain: scenario.domain,
      cefr_min: scenario.cefrMin,
      cefr_max: scenario.cefrMax,
      estimated_minutes: scenario.estimatedMinutes,
      learner_role: scenario.learnerRole,
      tutor_role: scenario.tutorRole,
      setting: scenario.setting,
      objectives: scenario.objectives,
      success_criteria: scenario.successCriteria,
      min_meaningful_spoken_turns: scenario.minMeaningfulSpokenTurns,
      max_duration_seconds: scenario.completionConditions.maxDurationSeconds,
      required_objective_keys:
        scenario.completionConditions.requiredObjectiveKeys,
      target_skill_ids: resolveIds(name, scenario.targetSkillKeys, skillId),
      target_vocabulary_item_ids: resolveIds(
        name,
        scenario.targetExpressionKeys,
        vocabularyId,
      ),
      feedback_focus_skill_ids: resolveIds(
        name,
        scenario.feedbackFocusHints,
        skillId,
      ),
      allowed_hints: scenario.allowedHints,
      difficulty_controls: scenario.difficultyControls,
      opening_de: scenario.opening.de,
      is_active: isActive,
    }),
  });
}

console.log(
  `Seeded ${skills.length} skills, ${expressions.length} expressions, and ${scenarios.length} scenarios through the Supabase Data API (${activateAll ? 'all active' : `${activeKeys.size} active`}).`,
);
