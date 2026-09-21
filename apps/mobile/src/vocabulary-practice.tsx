import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { learningClient } from "./learning-client";
import type { ScenarioVocabulary, VocabularyItem } from "./vocabulary-types";

function Action({
  title,
  onPress,
  testID,
  secondary = false,
}: {
  title: string;
  onPress: () => void;
  testID: string;
  secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      testID={testID}
      onPress={onPress}
      style={[styles.button, secondary && styles.secondary]}
    >
      <Text style={[styles.buttonText, secondary && styles.secondaryText]}>
        {title}
      </Text>
    </Pressable>
  );
}

export function vocabularyMeaning(item: VocabularyItem, language: string) {
  const exact = item.localizedGlosses[language];
  if (exact) return { text: exact, label: "Bedeutung" };
  const english = item.localizedGlosses["en-US"];
  return english
    ? { text: english, label: "Bedeutung (Englisch)" }
    : { text: item.lemma, label: "Deutsch – keine Übersetzung verfügbar" };
}

/** Self-check preparation only: never creates mastery evidence or spoken turns. */
export function VocabularyCards({
  catalog,
  language,
  onComplete,
}: {
  catalog: ScenarioVocabulary;
  language: string;
  onComplete: () => void;
}) {
  const words = catalog.items.filter((item) =>
    ["word", "collocation"].includes(item.itemType),
  );
  const sentences = catalog.items.filter(
    (item) => !["word", "collocation"].includes(item.itemType),
  );
  const [phase, setPhase] = useState<"words" | "sentences">("words");
  const [queue, setQueue] = useState(words);
  const [revealed, setRevealed] = useState(false);
  const item = queue[0];
  const total = phase === "words" ? words.length : sentences.length;
  const next = (repeat: boolean) => {
    setQueue((current) =>
      repeat && current[0]
        ? [...current.slice(1), current[0]]
        : current.slice(1),
    );
    setRevealed(false);
  };
  if (!words.length || !sentences.length)
    return (
      <View style={styles.card}>
        <Text style={styles.heading}>
          Die Vorbereitung ist noch nicht verfügbar.
        </Text>
        <Text style={styles.body}>
          Für dieses Szenario fehlen Wörter oder Satzmuster. Bitte wähle ein
          anderes Szenario.
        </Text>
      </View>
    );
  return (
    <View style={styles.container}>
      <Text style={styles.kicker}>
        {phase === "words" ? "1 · WÖRTER" : "2 · SÄTZE"} / 3 · GESPRÄCH
      </Text>
      <Text style={styles.heading}>
        {phase === "words"
          ? "Erst die Wörter. Dann du."
          : "Mach einen Satz daraus."}
      </Text>
      <Text style={styles.muted}>
        {phase === "words"
          ? "Sprich das Wort laut und überlege, was es bedeutet."
          : "Formuliere die Bedeutung laut auf Deutsch. Vergleiche danach mit dem Beispiel."}
      </Text>
      <Text accessibilityLiveRegion="polite" style={styles.progress}>
        {total - queue.length} von {total} selbst geprüft
      </Text>
      {item ? (
        <>
          <View style={styles.card}>
            <Text style={styles.kicker}>
              {phase === "words"
                ? "DEIN WORT"
                : vocabularyMeaning(item, language).label}
            </Text>
            <Text style={styles.phrase}>
              {phase === "words"
                ? item.lemma
                : vocabularyMeaning(item, language).text}
            </Text>
            {revealed && (
              <View style={styles.answer}>
                <Text style={styles.kicker}>
                  {phase === "words"
                    ? vocabularyMeaning(item, language).label
                    : "EIN MÖGLICHER SATZ"}
                </Text>
                <Text style={styles.body}>
                  {phase === "words"
                    ? vocabularyMeaning(item, language).text
                    : item.lemma}
                </Text>
              </View>
            )}
          </View>
          {!revealed ? (
            <Action
              testID="vocabulary-reveal"
              title={
                phase === "words" ? "Bedeutung zeigen" : "Beispielsatz zeigen"
              }
              onPress={() => setRevealed(true)}
            />
          ) : (
            <>
              <Action
                testID="vocabulary-known"
                title="Das konnte ich"
                onPress={() => next(false)}
              />
              <Action
                testID="vocabulary-repeat"
                title="Noch einmal üben"
                secondary
                onPress={() => next(true)}
              />
            </>
          )}
        </>
      ) : (
        <View style={styles.card}>
          <Text style={styles.heading}>
            {phase === "words"
              ? "Die Wörter sind vorbereitet."
              : "Bereit für dein Gespräch."}
          </Text>
          <Text style={styles.body}>
            {phase === "words"
              ? "Jetzt setzt du sie in passenden Sätzen ein."
              : "Nutze die Wörter jetzt frei im Rollenspiel. Du musst die Beispiele nicht auswendig aufsagen."}
          </Text>
          <Action
            testID={
              phase === "words" ? "vocabulary-sentences" : "vocabulary-complete"
            }
            title={
              phase === "words"
                ? "Weiter zu den Sätzen"
                : "Weiter zum Rollenspiel"
            }
            onPress={() => {
              if (phase === "words") {
                setPhase("sentences");
                setQueue(sentences);
                setRevealed(false);
              } else onComplete();
            }}
          />
        </View>
      )}
      <Text style={styles.note}>
        Selbstcheck ohne Aufnahme oder Bewertung. Deine gesprochenen Beiträge im
        Rollenspiel zählen separat.
      </Text>
    </View>
  );
}

export function VocabularyPractice({
  scenarioKey,
  language,
  onComplete,
}: {
  scenarioKey: string;
  language: string;
  onComplete: () => void;
}) {
  const query = useQuery({
    queryKey: ["scenario-vocabulary", scenarioKey],
    queryFn: () => learningClient.getScenarioVocabulary(scenarioKey),
    retry: false,
  });
  if (query.isPending)
    return <ActivityIndicator accessibilityLabel="Wortschatz wird geladen" />;
  if (query.isError)
    return (
      <View style={styles.card}>
        <Text accessibilityRole="alert" style={styles.body}>
          Der Wortschatz konnte nicht geladen werden. Bitte versuche es erneut.
        </Text>
        <Action
          testID="vocabulary-reload"
          title="Erneut laden"
          onPress={() => void query.refetch()}
        />
      </View>
    );
  return (
    <VocabularyCards
      key={`${scenarioKey}:${query.data.scenarioVersion}`}
      catalog={query.data}
      language={language}
      onComplete={onComplete}
    />
  );
}

const styles = StyleSheet.create({
  container: { gap: 16 },
  kicker: {
    fontSize: 12,
    fontWeight: "700",
    color: "#176b4d",
    letterSpacing: 1,
  },
  heading: {
    fontSize: 26,
    lineHeight: 34,
    fontWeight: "700",
    color: "#17221d",
  },
  phrase: { fontSize: 25, lineHeight: 35, fontWeight: "600", color: "#17221d" },
  body: { fontSize: 18, lineHeight: 27, color: "#17221d" },
  muted: { fontSize: 16, lineHeight: 24, color: "#526159" },
  progress: { fontSize: 14, color: "#526159" },
  card: {
    backgroundColor: "#ffffff",
    padding: 24,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#e2e8e3",
    gap: 18,
  },
  answer: { backgroundColor: "#e5f2ea", borderRadius: 16, padding: 18, gap: 8 },
  button: {
    backgroundColor: "#176b4d",
    borderRadius: 18,
    padding: 18,
    minHeight: 56,
    alignItems: "center",
  },
  buttonText: {
    color: "#ffffff",
    fontSize: 18,
    fontWeight: "700",
    textAlign: "center",
  },
  secondary: {
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#176b4d",
  },
  secondaryText: { color: "#176b4d" },
  note: { fontSize: 14, lineHeight: 21, color: "#526159" },
});
