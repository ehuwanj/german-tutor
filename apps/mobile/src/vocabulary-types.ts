export interface VocabularyItem {
  id: string;
  key: string;
  lemma: string;
  itemType: string;
  cefrLevel: string | null;
  localizedGlosses: Record<string, string>;
}
export interface ScenarioVocabulary {
  scenarioKey: string;
  scenarioVersion: number;
  items: VocabularyItem[];
}
