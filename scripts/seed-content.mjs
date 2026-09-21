import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const root = process.cwd();
const connectionString = process.env.DATABASE_URL;
const activateAll = process.argv.includes('--activate-all');
const activeKeys = new Set(
  activateAll
    ? []
    : (process.env.CONTENT_ACTIVE_SCENARIOS ?? '')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean),
);

if (!connectionString) {
  console.error('DATABASE_URL is required.');
  process.exit(2);
}

const readJson = (relativePath) =>
  JSON.parse(fs.readFileSync(path.join(root, relativePath), 'utf8'));
const skills = readJson('content/skills/skills.v1.json');
const expressions = readJson('content/expressions/expressions.v1.json');
const scenarioFiles = fs
  .readdirSync(path.join(root, 'content', 'scenarios'))
  .filter((name) => name.endsWith('.json'))
  .sort();
const scenarios = scenarioFiles.map((name) => ({
  name,
  value: readJson(path.join('content', 'scenarios', name)),
}));

const normalizedExpression = (lemma) =>
  lemma
    .normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .toLocaleLowerCase('de-DE')
    .replace(/[^\p{Letter}\p{Number}]+/gu, ' ')
    .trim();
const contentHash = (value) =>
  crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

const client = new pg.Client({ connectionString });
await client.connect();

try {
  await client.query('begin');

  // Definitions absent from the current authored catalog remain available to
  // historical sessions but must disappear from recommendations immediately.
  await client.query('update scenario_definitions set is_active = false where is_active = true');

  for (const skill of skills) {
    await client.query(
      `insert into skill_definitions
         (key, category, name_de, localized_names, cefr_min, cefr_max)
       values ($1, $2, $3, $4::jsonb, $5::cefr_level, $6::cefr_level)
       on conflict (key) do update set
         category = excluded.category,
         name_de = excluded.name_de,
         localized_names = excluded.localized_names,
         cefr_min = excluded.cefr_min,
         cefr_max = excluded.cefr_max`,
      [
        skill.key,
        skill.category,
        skill.nameDe,
        JSON.stringify(skill.localizedNames),
        skill.cefrMin ?? null,
        skill.cefrMax ?? null,
      ],
    );
  }

  for (const expression of expressions) {
    await client.query(
      `insert into vocabulary_items
         (key, lemma, normalized_key, item_type, cefr_level, localized_glosses, domains)
       values ($1, $2, $3, $4, $5::cefr_level, $6::jsonb, $7::jsonb)
       on conflict (key) do update set
         lemma = excluded.lemma,
         normalized_key = excluded.normalized_key,
         item_type = excluded.item_type,
         cefr_level = excluded.cefr_level,
         localized_glosses = excluded.localized_glosses,
         domains = excluded.domains`,
      [
        expression.key,
        expression.lemma,
        normalizedExpression(expression.lemma),
        expression.itemType,
        expression.cefrLevel ?? null,
        JSON.stringify(expression.localizedGlosses),
        JSON.stringify(expression.domains ?? []),
      ],
    );
  }

  const skillRows = await client.query('select id, key from skill_definitions');
  const vocabularyRows = await client.query('select id, key from vocabulary_items');
  const skillId = new Map(skillRows.rows.map((row) => [row.key, row.id]));
  const vocabularyId = new Map(
    vocabularyRows.rows.map((row) => [row.key, row.id]),
  );

  const latestVersions = new Map();
for (const { value } of scenarios) latestVersions.set(value.scenarioKey, Math.max(latestVersions.get(value.scenarioKey) ?? 0, value.version));

for (const { name, value: scenario } of scenarios) {
    const hash = contentHash(scenario);
    const existing = await client.query(
      'select content_hash from scenario_definitions where scenario_key=$1 and version=$2',
      [scenario.scenarioKey, scenario.version],
    );
    if (existing.rows[0] && existing.rows[0].content_hash !== hash) {
      throw new Error(
        `${name} changes published ${scenario.scenarioKey}@${scenario.version}; create a new version`,
      );
    }
    const resolveIds = (keys, source) =>
      keys.map((key) => {
        const id = source.get(key);
        if (!id) throw new Error(`${name} references unknown key ${key}`);
        return id;
      });
    const isActive = scenario.version === latestVersions.get(scenario.scenarioKey) && (activateAll || activeKeys.has(scenario.scenarioKey));
    const values = [
      scenario.scenarioKey,
      scenario.version,
      scenario.schemaVersion,
      hash,
      scenario.titleDe,
      JSON.stringify(scenario.localizedTitles),
      scenario.domain,
      scenario.cefrMin,
      scenario.cefrMax,
      scenario.estimatedMinutes,
      scenario.learnerRole,
      scenario.tutorRole,
      scenario.setting,
      JSON.stringify(scenario.objectives),
      JSON.stringify(scenario.successCriteria),
      scenario.minMeaningfulSpokenTurns,
      scenario.completionConditions.maxDurationSeconds,
      JSON.stringify(scenario.completionConditions.requiredObjectiveKeys),
      resolveIds(scenario.targetSkillKeys, skillId),
      resolveIds(scenario.targetExpressionKeys, vocabularyId),
      resolveIds(scenario.feedbackFocusHints, skillId),
      JSON.stringify(scenario.allowedHints),
      JSON.stringify(scenario.difficultyControls),
      scenario.opening.de,
      isActive,
    ];
    if (existing.rows[0]) {
      await client.query(
        'update scenario_definitions set is_active=$3 where scenario_key=$1 and version=$2',
        [scenario.scenarioKey, scenario.version, isActive],
      );
    } else {
      await client.query(
        `insert into scenario_definitions
           (scenario_key, version, schema_version, content_hash, title_de, localized_titles,
            domain, cefr_min, cefr_max, estimated_minutes, learner_role, tutor_role,
            setting, objectives, success_criteria, min_meaningful_spoken_turns,
            max_duration_seconds, required_objective_keys, target_skill_ids,
            target_vocabulary_item_ids, feedback_focus_skill_ids, allowed_hints,
            difficulty_controls, opening_de, is_active)
         values
           ($1,$2,$3,$4,$5,$6::jsonb,$7,$8::cefr_level,$9::cefr_level,$10,$11,$12,$13,
            $14::jsonb,$15::jsonb,$16,$17,$18::jsonb,$19::uuid[],$20::uuid[],
            $21::uuid[],$22::jsonb,$23::jsonb,$24,$25)`,
        values,
      );
    }
  }

  await client.query('commit');
  console.log(
    `Seeded ${skills.length} skills, ${expressions.length} expressions, and ${scenarios.length} scenarios (${activateAll ? 'all active' : `${activeKeys.size} active`}).`,
  );
} catch (error) {
  await client.query('rollback');
  throw error;
} finally {
  await client.end();
}
