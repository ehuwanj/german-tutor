import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useReducer, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { learningClient } from "../src/learning-client";
import { initialSessionState, sessionReducer } from "../src/session-machine";
import type { AppRoute, Feedback } from "../src/types";
import type { RealtimeTransport } from "../src/realtime-transport";

const colors = {
  ink: "#14221b",
  muted: "#5f6f66",
  cream: "#f5f1e8",
  card: "#fffdf8",
  green: "#176b4d",
  pale: "#dcece3",
  amber: "#e8a33b",
  red: "#a33d38",
};
const turns = [
  "Guten Tag. Wie hoch ist die Warmmiete?",
  "Sind die Nebenkosten darin enthalten?",
  "Ich möchte im Oktober einziehen.",
  "Ich interessiere mich für die Wohnung. Was ist der nächste Schritt?",
];
const hints = [
  "",
  "Interesse · nächster Schritt",
  "Ich interessiere mich … Was ist …?",
  "Ich interessiere mich für die Wohnung. Was ist der nächste Schritt?",
];
const learnerLanguages = [
  ["zh-CN", "中文"],
  ["en-US", "English"],
  ["fr-FR", "Français"],
  ["it-IT", "Italiano"],
] as const;
const languageTagPattern = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u;

function Button({
  title,
  onPress,
  secondary = false,
  disabled = false,
  testID,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.secondaryButton,
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <Text
        style={[styles.buttonText, secondary && styles.secondaryButtonText]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

function Header({
  title,
  route,
  go,
}: {
  title: string;
  route: AppRoute;
  go: (route: AppRoute) => void;
}) {
  return (
    <View style={styles.header}>
      <Text style={styles.brand}>vmate</Text>
      <Text accessibilityRole="header" style={styles.headerTitle}>
        {title}
      </Text>
      {["today", "review", "progress"].includes(route) && (
        <View style={styles.tabs}>
          <Pressable onPress={() => go("today")}>
            <Text style={route === "today" ? styles.tabActive : styles.tab}>
              Heute
            </Text>
          </Pressable>
          <Pressable onPress={() => go("review")}>
            <Text style={route === "review" ? styles.tabActive : styles.tab}>
              Review
            </Text>
          </Pressable>
          <Pressable onPress={() => go("progress")}>
            <Text style={route === "progress" ? styles.tabActive : styles.tab}>
              Fortschritt
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

export default function HomeScreen() {
  const [route, setRoute] = useState<AppRoute>("welcome");
  const [goal, setGoal] = useState("daily_life");
  const [cefr, setCefr] = useState("B1");
  const [learnerLanguage, setLearnerLanguage] = useState("zh-CN");
  const [sessionId, setSessionId] = useState("");
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const realtime = useRef<RealtimeTransport | null>(null);
  const speechStartedAt = useRef<number | null>(null);
  const [session, dispatch] = useReducer(sessionReducer, initialSessionState);
  const queryClient = useQueryClient();
  const mission = useQuery({
    queryKey: ["mission"],
    queryFn: () => learningClient.getMission(),
    enabled: route === "today" || route === "briefing",
  });
  const reviews = useQuery({
    queryKey: ["reviews"],
    queryFn: () => learningClient.getReviews(),
    enabled: route === "review",
  });
  const progress = useQuery({
    queryKey: ["progress"],
    queryFn: () => learningClient.getProgress(),
    enabled: route === "progress",
  });
  const busy = useMutation({
    mutationFn: async (action: () => Promise<void>) => action(),
  });
  const go = (next: AppRoute) => setRoute(next);
  const startSession = () =>
    busy.mutate(async () => {
      const id = await learningClient.createSession(
        mission.data?.scenarioKey ?? "housing.viewing_apartment",
      );
      setSessionId(id);
      // Adopt this Scenario's speaking minimum before the first turn, so the
      // finish gate cannot disagree with the server's.
      dispatch({
        type: "RESET",
        minSpokenTurns:
          mission.data?.minMeaningfulSpokenTurns ??
          initialSessionState.minSpokenTurns,
      });
      go("session");
    });
  const connectRealtime = () =>
    busy.mutate(async () => {
      const { RealtimeTransport: NativeRealtimeTransport } =
        await import("../src/realtime-transport");
      const transport = new NativeRealtimeTransport(
        (sdpOffer) => learningClient.initializeRealtime(sessionId, sdpOffer),
        {
          onState: (state) => {
            if (state === "reconnecting") dispatch({ type: "NETWORK_LOST" });
            if (state === "error") dispatch({ type: "FAILED" });
            if (state === "connected") dispatch({ type: "RETRY" });
          },
          onEvent: (event) => {
            if (event.type === "input_audio_buffer.speech_started") {
              speechStartedAt.current = Date.now();
              transport.interrupt();
            }
            if (
              event.type ===
                "conversation.item.input_audio_transcription.completed" &&
              typeof event.transcript === "string"
            ) {
              dispatch({ type: "SUBMIT_SPEECH", transcript: event.transcript });
              const speechMs = speechStartedAt.current
                ? Math.min(
                    90_000,
                    Math.max(0, Date.now() - speechStartedAt.current),
                  )
                : 0;
              speechStartedAt.current = null;
              void learningClient
                .submitSpeech(sessionId, event.transcript, speechMs)
                .catch(() => dispatch({ type: "FAILED" }));
            }
            if (
              event.type === "conversation.item.done" &&
              typeof event.item === "object" &&
              event.item !== null
            ) {
              const item = event.item as {
                role?: string;
                content?: Array<{ transcript?: string }>;
              };
              const transcript = item.content?.find(
                (part) => typeof part.transcript === "string",
              )?.transcript;
              if (item.role === "assistant" && transcript)
                dispatch({ type: "AI_RESPONDED", transcript });
            }
            if (event.type === "response.done")
              dispatch({ type: "AI_FINISHED" });
          },
          onError: () => dispatch({ type: "FAILED" }),
        },
      );
      realtime.current = transport;
      await transport.connect();
    });
  const record = () => {
    if (session.voice !== "listening") {
      dispatch({ type: "START_LISTENING" });
      return;
    }
    const transcript =
      turns[Math.min(session.spokenTurns, turns.length - 1)] ?? turns[0]!;
    dispatch({ type: "SUBMIT_SPEECH", transcript });
    void learningClient
      .submitSpeech(sessionId, transcript)
      .then((reply) => {
        dispatch({ type: "AI_RESPONDED", transcript: reply });
        setTimeout(() => dispatch({ type: "AI_FINISHED" }), 350);
      })
      .catch(() => dispatch({ type: "FAILED" }));
  };
  const screenTitle = useMemo(
    () =>
      ({
        welcome: "Willkommen",
        onboarding: "Dein Lernziel",
        baseline: "Sprechprobe",
        today: "Heute",
        briefing: "Vorbereitung",
        session: "Wohnungsbesichtigung",
        feedback: "Dein Feedback",
        retry: "Noch einmal anwenden",
        review: "Review",
        progress: "Fortschritt",
      })[route],
    [route],
  );

  return (
    <SafeAreaView style={styles.safe}>
      <Header title={screenTitle} route={route} go={go} />
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        {route === "welcome" && (
          <>
            <Text style={styles.hero}>
              Sprich Deutsch.{"\n"}Jeden Tag ein bisschen sicherer.
            </Text>
            <Text style={styles.lead}>
              Realistische Situationen, fokussiertes Feedback und genau die
              Übung, die du als Nächstes brauchst.
            </Text>
            <Button
              testID="start-onboarding"
              title="Loslegen"
              onPress={() =>
                busy.mutate(async () => {
                  await learningClient.signIn();
                  go("onboarding");
                })
              }
            />
            <Text style={styles.privacy}>
              Privat und lernorientiert · Rohaufnahmen werden standardmäßig am
              nächsten Kalendertag gelöscht.
            </Text>
          </>
        )}

        {route === "onboarding" && (
          <>
            <Text style={styles.kicker}>SCHRITT 1 VON 2</Text>
            <Text style={styles.heroSmall}>
              Wofür möchtest du Deutsch sprechen?
            </Text>
            <View style={styles.chips}>
              {[
                ["daily_life", "Alltag"],
                ["work", "Arbeit"],
                ["confidence", "Sicherheit"],
              ].map(([key, label]) => (
                <Pressable
                  key={key}
                  onPress={() => setGoal(key!)}
                  style={[styles.chip, goal === key && styles.chipActive]}
                >
                  <Text
                    style={
                      goal === key ? styles.chipTextActive : styles.chipText
                    }
                  >
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.label}>Ungefähres Niveau</Text>
            <View style={styles.chips}>
              {["A2", "B1", "B2"].map((value) => (
                <Pressable
                  key={value}
                  onPress={() => setCefr(value)}
                  style={[styles.chip, cefr === value && styles.chipActive]}
                >
                  <Text
                    style={
                      cefr === value ? styles.chipTextActive : styles.chipText
                    }
                  >
                    {value}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.label}>Sprache für Erklärungen</Text>
            <View style={styles.chips}>
              {learnerLanguages.map(([tag, label]) => (
                <Pressable
                  key={tag}
                  testID={`learner-language-${tag}`}
                  onPress={() => setLearnerLanguage(tag)}
                  style={[
                    styles.chip,
                    learnerLanguage === tag && styles.chipActive,
                  ]}
                >
                  <Text
                    style={
                      learnerLanguage === tag
                        ? styles.chipTextActive
                        : styles.chipText
                    }
                  >
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.label}>Andere Sprache (BCP-47-Code)</Text>
            <TextInput
              accessibilityLabel="Andere Sprache"
              testID="learner-language-custom"
              autoCapitalize="none"
              autoCorrect={false}
              value={learnerLanguage}
              onChangeText={setLearnerLanguage}
              placeholder="z. B. es-ES"
              style={styles.input}
            />
            <Button
              title="Weiter zur Sprechprobe"
              disabled={!languageTagPattern.test(learnerLanguage)}
              onPress={() =>
                busy.mutate(async () => {
                  await learningClient.onboard({
                    goal,
                    cefr,
                    learnerLanguage,
                  });
                  go("baseline");
                })
              }
            />
          </>
        )}

        {route === "baseline" && (
          <>
            <Text style={styles.kicker}>SCHRITT 2 VON 2</Text>
            <Text style={styles.heroSmall}>Eine kurze Sprechprobe</Text>
            <Text style={styles.lead}>
              Erzähle auf Deutsch, warum du lernst und welche Alltagssituation
              dir schwerfällt. Diese erste Einschätzung bleibt bewusst
              vorläufig.
            </Text>
            <Card>
              <Text style={styles.cardTitle}>2–4 Minuten sprechen</Text>
              <Text style={styles.muted}>
                Im Testmodus wird eine sichere Aufnahme simuliert.
              </Text>
              <View style={styles.mic}>
                <Text style={styles.micIcon}>●</Text>
                <Text>Bereit</Text>
              </View>
            </Card>
            <Button
              testID="complete-baseline"
              title="Sprechprobe aufnehmen"
              onPress={() =>
                busy.mutate(async () => {
                  await learningClient.submitBaseline(120);
                  await queryClient.invalidateQueries();
                  go("today");
                })
              }
            />
          </>
        )}

        {route === "today" &&
          (mission.isLoading ? (
            <ActivityIndicator />
          ) : (
            <>
              <Text style={styles.kicker}>GUTEN TAG 👋</Text>
              <Text style={styles.heroSmall}>Heute reichen 8 Minuten.</Text>
              <Card>
                <Text style={styles.eyebrow}>FÜR DICH EMPFOHLEN</Text>
                <Text style={styles.cardTitle}>{mission.data?.title}</Text>
                <Text style={styles.meta}>
                  B1 · Wohnen · {mission.data?.estimatedMinutes} Min.
                </Text>
                <View style={styles.reason}>
                  <Text style={styles.reasonTitle}>Warum das?</Text>
                  <Text style={styles.muted}>{mission.data?.reason}</Text>
                </View>
                <Button
                  testID="open-mission"
                  title="Sprechen starten"
                  onPress={() => go("briefing")}
                />
              </Card>
              <Text style={styles.sectionTitle}>Diese Woche</Text>
              <Text style={styles.muted}>
                Deine Sprechzeit erscheint nach der ersten Übung im Fortschritt.
              </Text>
            </>
          ))}

        {route === "briefing" && (
          <>
            <Text style={styles.meta}>WOHNEN · B1 · 8 MIN.</Text>
            <Text style={styles.heroSmall}>Wohnungsbesichtigung</Text>
            <Card>
              <Text style={styles.label}>Du</Text>
              <Text style={styles.cardText}>
                Interessent:in für die Wohnung
              </Text>
              <Text style={styles.label}>AI</Text>
              <Text style={styles.cardText}>Vermieterin Frau Keller</Text>
            </Card>
            <Text style={styles.sectionTitle}>Deine Aufgabe</Text>
            {[
              "Warmmiete und Nebenkosten klären",
              "Einzugstermin nennen",
              "Interesse ausdrücken und nächsten Schritt erfragen",
            ].map((item) => (
              <Text key={item} style={styles.check}>
                ✓ {item}
              </Text>
            ))}
            <Button
              testID="start-session"
              title="Rollenspiel starten"
              onPress={startSession}
            />
          </>
        )}

        {route === "session" && (
          <>
            <View
              style={[
                styles.voiceBanner,
                session.voice === "error" && styles.errorBanner,
              ]}
              accessibilityLiveRegion="assertive"
            >
              <Text style={styles.voiceTitle}>
                {
                  {
                    ready: "Bereit – tippe zum Sprechen",
                    listening: "Ich höre zu",
                    processing: "Antwort wird verarbeitet",
                    ai_speaking: "Frau Keller spricht",
                    reconnecting: "Verbindung wird wiederhergestellt",
                    error: "Technisches Problem",
                    paused: "Pausiert",
                  }[session.voice]
                }
              </Text>
              <Text>
                {session.spokenTurns} gesprochene Beiträge · Text zählt nicht
                als Sprechleistung
              </Text>
            </View>
            {session.captions && (
              <Card>
                <Text style={styles.cardTitle}>Untertitel</Text>
                {session.transcript.slice(-4).map((line, i) => (
                  <Text style={styles.transcript} key={`${i}-${line}`}>
                    {line}
                  </Text>
                ))}
              </Card>
            )}
            {session.hintLevel > 0 && (
              <View style={styles.hint}>
                <Text style={styles.reasonTitle}>
                  Hinweis {session.hintLevel}/3
                </Text>
                <Text>{hints[session.hintLevel]}</Text>
              </View>
            )}
            {process.env.EXPO_PUBLIC_USE_REALTIME === "true" &&
              realtime.current === null && (
                <Card>
                  <Text style={styles.cardTitle}>Live-Gespräch verbinden</Text>
                  <Text style={styles.muted}>
                    Deine Stimme wird für dieses Rollenspiel von OpenAI
                    verarbeitet. Die App erhält keinen Anbieter-Schlüssel.
                  </Text>
                  <Button
                    title="Mikrofon freigeben"
                    onPress={connectRealtime}
                  />
                </Card>
              )}
            <Button
              testID="record-turn"
              title={
                session.voice === "listening" ? "Aufnahme senden" : "Sprechen"
              }
              onPress={record}
              disabled={!["ready", "listening"].includes(session.voice)}
            />
            <View style={styles.row}>
              <Button
                testID="next-hint"
                secondary
                title={`Hinweis ${session.hintLevel}/3`}
                onPress={() => dispatch({ type: "NEXT_HINT" })}
              />
              <Button
                testID="toggle-captions"
                secondary
                title={session.captions ? "Untertitel aus" : "Untertitel an"}
                onPress={() => dispatch({ type: "TOGGLE_CAPTIONS" })}
              />
            </View>
            {/*
              Deterministic interruption for the end-to-end suite. Gated on an
              explicit E2E flag so it never reaches a shipped build; a real network
              drop cannot be toggled reliably from Maestro on both platforms.
            */}
            {process.env.EXPO_PUBLIC_E2E === "true" && (
              <View style={styles.row}>
                <Button
                  testID="simulate-network-loss"
                  secondary
                  title="Verbindung verlieren (E2E)"
                  onPress={() => dispatch({ type: "NETWORK_LOST" })}
                />
                <Button
                  testID="recover-session"
                  secondary
                  title="Erneut versuchen (E2E)"
                  onPress={() => dispatch({ type: "RETRY" })}
                />
              </View>
            )}
            <View style={styles.row}>
              <Button
                testID="toggle-pause"
                secondary
                title={session.voice === "paused" ? "Fortsetzen" : "Pause"}
                onPress={() =>
                  (() => {
                    const resuming = session.voice === "paused";
                    realtime.current?.setMicrophoneEnabled(resuming);
                    dispatch({ type: resuming ? "RESUME" : "PAUSE" });
                  })()
                }
              />
              <Button
                testID="finish-session"
                secondary
                title={
                  session.canFinish
                    ? "Szene beenden"
                    : `${Math.max(0, session.minSpokenTurns - session.spokenTurns)} Beiträge fehlen`
                }
                disabled={!session.canFinish}
                onPress={() =>
                  busy.mutate(async () => {
                    await realtime.current?.close();
                    realtime.current = null;
                    const value =
                      await learningClient.completeRoleplay(sessionId);
                    setFeedback(value);
                    go("feedback");
                  })
                }
              />
            </View>
            {session.voice === "error" && (
              <Button
                title="Erneut versuchen"
                onPress={() => {
                  if (realtime.current)
                    void realtime.current
                      .reconnect()
                      .catch(() => dispatch({ type: "FAILED" }));
                  else dispatch({ type: "RETRY" });
                }}
              />
            )}
          </>
        )}

        {route === "feedback" && feedback && (
          <>
            <Text style={styles.success}>✓ Aufgabe geschafft</Text>
            <Text style={styles.heroSmall}>{feedback.strength}</Text>
            {feedback.items.map((item) => (
              <Card key={item.id}>
                <Text style={styles.eyebrow}>FOKUS</Text>
                <Text style={styles.cardTitle}>{item.title}</Text>
                <Text style={styles.wrong}>{item.originalDe}</Text>
                <Text style={styles.correct}>{item.correctedDe}</Text>
                <Text style={styles.muted}>{item.explanation}</Text>
                <View style={styles.ratingRow}>
                  {[
                    ["helpful", "Hilfreich"],
                    ["not_helpful", "Nicht hilfreich"],
                    ["not_an_error", "Kein Fehler"],
                  ].map(([value, label]) => (
                    <Pressable
                      accessibilityRole="button"
                      key={value}
                      onPress={() =>
                        void learningClient.rateFeedback(
                          item.id,
                          value as "helpful" | "not_helpful" | "not_an_error",
                        )
                      }
                    >
                      <Text style={styles.rating}>{label}</Text>
                    </Pressable>
                  ))}
                </View>
              </Card>
            ))}
            <Button
              testID="start-retry"
              title="Jetzt im Kontext anwenden"
              onPress={() => go("retry")}
            />
          </>
        )}

        {route === "retry" && feedback && (
          <>
            <Text style={styles.heroSmall}>Nutze die bessere Form selbst.</Text>
            <Card>
              <Text style={styles.cardTitle}>Deine Situation</Text>
              <Text style={styles.cardText}>{feedback.retryPrompt}</Text>
            </Card>
            <Button
              testID="submit-retry"
              title="Antwort sprechen"
              onPress={() =>
                busy.mutate(async () => {
                  const ok = await learningClient.submitRetry(
                    sessionId,
                    "Ich interessiere mich für die Wohnung. Was ist der nächste Schritt?",
                  );
                  if (ok) {
                    await queryClient.invalidateQueries();
                    Alert.alert(
                      "Gut angewendet",
                      "Die Wiederholung zählt als eigene Sprech-Evidenz.",
                      [{ text: "Zum Review", onPress: () => go("review") }],
                    );
                  }
                })
              }
            />
            <Text style={styles.muted}>
              Eine getippte Antwort wäre möglich, würde aber nicht als
              Sprech-Evidenz zählen.
            </Text>
          </>
        )}

        {route === "review" &&
          (reviews.isLoading ? (
            <ActivityIndicator />
          ) : (
            <>
              <Text style={styles.heroSmall}>
                Kleine Wiederholung, kein Rückstand.
              </Text>
              {reviews.data?.length ? (
                reviews.data.map((item) => (
                  <Card key={item.id}>
                    <Text style={styles.eyebrow}>
                      {item.requiresSpeech ? "SPRECHEN" : "ÜBEN"}
                    </Text>
                    <Text style={styles.cardTitle}>{item.prompt}</Text>
                    <Button
                      title="Antwort sprechen"
                      onPress={() =>
                        busy.mutate(async () => {
                          await learningClient.submitReview(
                            item.id,
                            "unassisted_success",
                            "speech",
                          );
                          await queryClient.invalidateQueries({
                            queryKey: ["reviews"],
                          });
                          Alert.alert(
                            "Erledigt",
                            "Du hast den Ausdruck wieder aktiv produziert.",
                          );
                        })
                      }
                    />
                    <Pressable
                      onPress={() =>
                        void learningClient.submitReview(
                          item.id,
                          "unassisted_success",
                          "text",
                        )
                      }
                    >
                      <Text style={styles.textFallback}>
                        Barrierefreie Texteingabe (keine Sprech-Evidenz)
                      </Text>
                    </Pressable>
                  </Card>
                ))
              ) : (
                <Card>
                  <Text style={styles.cardTitle}>Heute ist nichts fällig.</Text>
                  <Text style={styles.muted}>
                    Nach einer Übung erscheint hier eine kleine Auswahl.
                  </Text>
                </Card>
              )}
            </>
          ))}

        {route === "progress" &&
          (progress.isLoading ? (
            <ActivityIndicator />
          ) : (
            progress.data && (
              <>
                <Text style={styles.heroSmall}>
                  Dein Lernen, ohne Scheingenauigkeit.
                </Text>
                <View style={styles.stats}>
                  <Card>
                    <Text style={styles.stat}>
                      {Math.round(progress.data.meaningfulSpeakingSeconds / 60)}
                    </Text>
                    <Text>Min. gesprochen</Text>
                  </Card>
                  <Card>
                    <Text style={styles.stat}>
                      {progress.data.speakingDays}
                    </Text>
                    <Text>Sprechtage</Text>
                  </Card>
                  <Card>
                    <Text style={styles.stat}>
                      {progress.data.completedSessions}
                    </Text>
                    <Text>Szenarien</Text>
                  </Card>
                </View>
                <Text style={styles.sectionTitle}>Verbessert sich</Text>
                {progress.data.improvingSkills.length ? (
                  progress.data.improvingSkills.map((x) => (
                    <Text style={styles.check} key={x}>
                      ✓ {x}
                    </Text>
                  ))
                ) : (
                  <Text style={styles.muted}>
                    Noch nicht genug Evidenz für einen Trend.
                  </Text>
                )}
                <Text style={styles.sectionTitle}>Nächster Fokus</Text>
                {progress.data.focusAreas.map((x) => (
                  <Text style={styles.focus} key={x}>
                    → {x}
                  </Text>
                ))}
                <Text style={styles.sectionTitle}>Aktive Ausdrücke</Text>
                <Text style={styles.cardText}>
                  +{progress.data.newlyProducedExpressions} neu gesprochen
                </Text>
                <Text style={styles.sectionTitle}>Niveau-Trend</Text>
                <Text style={styles.cardText}>
                  {progress.data.cefrTrend?.band ?? "Unbekannt"} ·{" "}
                  {progress.data.cefrTrend?.direction === "improving"
                    ? "positive Tendenz"
                    : "noch unsicher"}
                </Text>
                <Text style={styles.muted}>
                  Die Einschätzung ist evidenzbasiert und bleibt veränderbar.
                </Text>
              </>
            )
          ))}
        {busy.isPending && (
          <ActivityIndicator color={colors.green} size="large" />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.cream },
  container: { padding: 22, gap: 16, paddingBottom: 48 },
  header: {
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 12,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: "#dfe3dd",
  },
  brand: {
    color: colors.green,
    fontWeight: "900",
    letterSpacing: 2,
    fontSize: 14,
  },
  headerTitle: {
    color: colors.ink,
    fontWeight: "700",
    fontSize: 19,
    marginTop: 4,
  },
  tabs: { flexDirection: "row", gap: 24, marginTop: 13 },
  tab: { color: colors.muted },
  tabActive: { color: colors.green, fontWeight: "800" },
  hero: {
    color: colors.ink,
    fontSize: 37,
    lineHeight: 44,
    fontWeight: "800",
    marginTop: 28,
  },
  heroSmall: {
    color: colors.ink,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: "800",
  },
  lead: { color: colors.muted, fontSize: 17, lineHeight: 25 },
  kicker: {
    color: colors.green,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1.2,
    marginTop: 12,
  },
  privacy: { color: colors.muted, lineHeight: 20, fontSize: 13 },
  button: {
    backgroundColor: colors.green,
    minHeight: 52,
    borderRadius: 15,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
    flexGrow: 1,
  },
  buttonText: {
    color: "white",
    fontWeight: "800",
    fontSize: 16,
    textAlign: "center",
  },
  secondaryButton: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.green,
  },
  secondaryButtonText: { color: colors.green },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.8 },
  card: {
    backgroundColor: colors.card,
    padding: 18,
    borderRadius: 18,
    gap: 9,
    borderWidth: 1,
    borderColor: "#e5e3dc",
  },
  cardTitle: {
    color: colors.ink,
    fontWeight: "800",
    fontSize: 20,
    lineHeight: 26,
  },
  cardText: { color: colors.ink, fontSize: 16, lineHeight: 23 },
  muted: { color: colors.muted, lineHeight: 21 },
  label: { color: colors.muted, fontWeight: "700", marginTop: 8 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: "#aeb9b2",
    borderRadius: 12,
    paddingHorizontal: 14,
    color: colors.ink,
    backgroundColor: colors.card,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  chip: {
    borderWidth: 1,
    borderColor: "#aeb9b2",
    borderRadius: 22,
    paddingHorizontal: 17,
    paddingVertical: 11,
  },
  chipActive: { backgroundColor: colors.green, borderColor: colors.green },
  chipText: { color: colors.ink },
  chipTextActive: { color: "white", fontWeight: "800" },
  mic: {
    minHeight: 120,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  micIcon: { color: colors.red, fontSize: 36 },
  eyebrow: {
    color: colors.green,
    fontWeight: "800",
    fontSize: 11,
    letterSpacing: 1,
  },
  meta: { color: colors.muted, fontWeight: "600" },
  reason: {
    backgroundColor: colors.pale,
    padding: 13,
    borderRadius: 12,
    gap: 4,
  },
  reasonTitle: { color: colors.ink, fontWeight: "800" },
  sectionTitle: {
    color: colors.ink,
    fontSize: 19,
    fontWeight: "800",
    marginTop: 8,
  },
  check: { color: colors.green, fontSize: 16, lineHeight: 25 },
  focus: { color: colors.amber, fontSize: 16, fontWeight: "700" },
  voiceBanner: {
    backgroundColor: colors.pale,
    borderRadius: 18,
    padding: 18,
    gap: 5,
    alignItems: "center",
  },
  errorBanner: { backgroundColor: "#f4d9d5" },
  voiceTitle: { fontSize: 20, color: colors.ink, fontWeight: "800" },
  transcript: { color: colors.ink, lineHeight: 21 },
  hint: { backgroundColor: "#fff0cf", padding: 15, borderRadius: 14, gap: 4 },
  row: { flexDirection: "row", gap: 10 },
  success: { color: colors.green, fontWeight: "900", fontSize: 17 },
  wrong: {
    color: colors.red,
    textDecorationLine: "line-through",
    fontSize: 16,
  },
  correct: { color: colors.green, fontWeight: "800", fontSize: 16 },
  ratingRow: { flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 8 },
  rating: { color: colors.green, textDecorationLine: "underline" },
  textFallback: {
    color: colors.muted,
    textDecorationLine: "underline",
    textAlign: "center",
    padding: 8,
  },
  stats: { flexDirection: "row", gap: 7 },
  stat: { color: colors.green, fontSize: 28, fontWeight: "900" },
});
