import { sql, type Kysely } from "kysely";
import type { Database } from "@ai-tutor/data-supabase";
import { ScenarioVocabularyResponseSchema } from "@ai-tutor/contracts";

/** Read the active authored version; never invent vocabulary for a missing link. */
export async function readScenarioVocabulary(
  db: Kysely<Database>,
  scenarioKey: string,
) {
  const definitions = await sql<{
    version: number;
    target_vocabulary_item_ids: string[];
  }>`
    select version, target_vocabulary_item_ids from scenario_definitions
    where scenario_key = ${scenarioKey} and is_active = true
    order by version desc limit 1`.execute(db);
  const definition = definitions.rows[0];
  if (!definition) return null;
  const ids = definition.target_vocabulary_item_ids;
  const result = await sql<{
    id: string;
    key: string;
    lemma: string;
    item_type: string;
    cefr_level: string | null;
    localized_glosses: Record<string, string>;
  }>`select id, key, lemma, item_type, cefr_level, localized_glosses
    from vocabulary_items where id = any(${ids}::uuid[])
    order by array_position(${ids}::uuid[], id)`.execute(db);
  if (result.rows.length !== ids.length)
    throw new Error("invalid_vocabulary_catalog");
  return ScenarioVocabularyResponseSchema.parse({
    scenarioKey,
    scenarioVersion: definition.version,
    items: result.rows.map((row) => ({
      id: row.id,
      key: row.key,
      lemma: row.lemma,
      itemType: row.item_type,
      cefrLevel: row.cefr_level,
      localizedGlosses: row.localized_glosses,
    })),
  });
}
