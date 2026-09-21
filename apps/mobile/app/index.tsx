import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  AppState,
  Alert,
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { launchSession } from "../src/session-launch";
import type { ActiveSession } from "../src/learning-client";
import { learningClient } from "../src/learning-client";
import { VoiceSample } from "../src/voice-sample";
import { SpokenRetryView } from "../src/spoken-retry-view";
import { VocabularyPractice } from "../src/vocabulary-practice";
import { scenarioBriefings } from "../src/scenario-briefings";
import { RealtimeSpeechTracker } from "../src/realtime-speech";
import { voiceErrorMessage } from "../src/voice-errors";
import { realtimeResponseProblem } from "../src/realtime-response";
import { authErrorMessage } from "../src/auth-errors";
import { initialSessionState, sessionReducer } from "../src/session-machine";
import type { AppRoute, Feedback, ScenarioRecommendation } from "../src/types";
import type { RealtimeTransport } from "../src/realtime-transport";

const colors = {
  ink: "#17221d",
  muted: "#66736c",
  cream: "#f7f8f4",
  card: "#ffffff",
  green: "#176b4d",
  greenDark: "#0f4f39",
  pale: "#e5f2ea",
  amber: "#d58b28",
  red: "#a4433d",
  line: "#e2e8e3",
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
  ["zh-CN", "Chinesisch"],
  ["en-US", "Englisch"],
  ["fr-FR", "Französisch"],
  ["it-IT", "Italienisch"],
] as const;
const additionalLearnerLanguages = [
  ["es-ES", "Spanisch"],
  ["pt-PT", "Portugiesisch"],
  ["pl-PL", "Polnisch"],
  ["tr-TR", "Türkisch"],
  ["uk-UA", "Ukrainisch"],
  ["ar", "Arabisch"],
] as const;
const languageTagPattern = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const usingHttpApi = process.env.EXPO_PUBLIC_USE_HTTP_API === "true";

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
  home,
}: {
  title: string;
  route: AppRoute;
  go: (route: AppRoute) => void;
  home: () => void;
}) {
  return (
    <View style={styles.header}>
      <View style={styles.headerTop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="VMate – zur Startseite"
          onPress={home}
          style={styles.brandButton}
        >
          <Text style={styles.brand}>VMate</Text>
          <Text style={styles.tagline}>dein Deutschcoach</Text>
        </Pressable>
        <View style={styles.headerActions}>
          {route !== "welcome" && route !== "today" && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Zur Startseite"
              testID="go-home"
              onPress={home}
              style={styles.settingsButton}
            >
              <Text style={styles.homeLink}>⌂ Start</Text>
            </Pressable>
          )}
          {["today", "practice", "review", "progress"].includes(route) && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Einstellungen"
              testID="open-settings"
              onPress={() => go("settings")}
              style={styles.settingsButton}
            >
              <Text style={styles.settingsIcon}>⚙</Text>
            </Pressable>
          )}
        </View>
      </View>
      <Text accessibilityRole="header" style={styles.headerTitle}>
        {title}
      </Text>
    </View>
  );
}

const mainRoutes: Array<{ route: AppRoute; icon: string; label: string }> = [
  { route: "today", icon: "⌂", label: "Heute" },
  { route: "practice", icon: "◉", label: "Üben" },
  { route: "review", icon: "↻", label: "Review" },
  { route: "progress", icon: "↗", label: "Fortschritt" },
];

function BottomNav({
  route,
  go,
}: {
  route: AppRoute;
  go: (route: AppRoute) => void;
}) {
  return (
    <View style={styles.bottomNav} accessibilityRole="tablist">
      {mainRoutes.map((item) => (
        <Pressable
          key={item.route}
          accessibilityRole="tab"
          accessibilityState={{ selected: route === item.route }}
          onPress={() => go(item.route)}
          style={styles.navItem}
        >
          <Text
            style={[styles.navIcon, route === item.route && styles.navActive]}
          >
            {item.icon}
          </Text>
          <Text
            style={[styles.navLabel, route === item.route && styles.navActive]}
          >
            {item.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

export default function HomeScreen() {
  const [route, setRoute] = useState<AppRoute>("welcome");
  const [authenticated, setAuthenticated] = useState(false);
  const [restoring, setRestoring] = useState(usingHttpApi);
  const [restoreError, setRestoreError] = useState(false);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  useEffect(() => {
    if (!usingHttpApi) return;
    let active = true;
    setRestoring(true);
    setRestoreError(false);
    learningClient.restoreSession!()
      .then((next) => {
        if (active) {
          setAuthenticated(next !== null);
          setRoute(next ?? "welcome");
        }
      })
      .catch(() => {
        if (active) setRestoreError(true);
      })
      .finally(() => {
        if (active) setRestoring(false);
      });
    return () => {
      active = false;
    };
  }, [restoreAttempt]);
  const [goal, setGoal] = useState("daily_life");
  const [cefr, setCefr] = useState("B1");
  const [learnerLanguage, setLearnerLanguage] = useState("zh-CN");
  const [baselineFromSettings, setBaselineFromSettings] = useState(false);
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const emailInput = useRef<TextInput>(null);
  const [sessionId, setSessionId] = useState("");
  const [sessionScenarioKey, setSessionScenarioKey] = useState("");
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [selectedScenario, setSelectedScenario] =
    useState<ScenarioRecommendation | null>(null);
  const [launchConflict, setLaunchConflict] = useState<ActiveSession | null>(
    null,
  );
  const realtime = useRef<RealtimeTransport | null>(null);
  const navigationVersion = useRef(0);
  const [voiceConnected, setVoiceConnected] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [microphoneEnabled, setMicrophoneEnabled] = useState(false);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active" && realtime.current) {
        realtime.current.setMicrophoneEnabled(false);
        setMicrophoneEnabled(false);
      }
    });
    return () => {
      subscription.remove();
      void realtime.current?.close();
    };
  }, []);

  const [session, dispatch] = useReducer(sessionReducer, initialSessionState);
  const queryClient = useQueryClient();
  const [preparedScenario, setPreparedScenario] = useState<string | null>(null);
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
  const recommendations = useQuery({
    queryKey: ["recommendations"],
    queryFn: () => learningClient.getRecommendations(),
    enabled: route === "practice",
  });
  const progress = useQuery({
    queryKey: ["progress"],
    queryFn: () => learningClient.getProgress(),
    enabled: route === "progress",
  });
  const busy = useMutation({
    mutationFn: async (action: () => Promise<void>) => action(),
  });
  const briefing =
    scenarioBriefings[
      (route === "session" ? sessionScenarioKey : undefined) ??
        selectedScenario?.scenarioKey ??
        mission.data?.scenarioKey ??
        "housing.viewing_apartment"
    ];
  const go = useCallback(
    (next: AppRoute) => {
      navigationVersion.current++;
      Keyboard.dismiss();
      if (route === "session" && next !== "session") {
        void realtime.current?.close();
        realtime.current = null;
        setVoiceConnected(false);
        setMicrophoneEnabled(false);
      }
      setLaunchConflict(null);
      setRoute(next);
    },
    [route],
  );
  const home = useCallback(() => {
    go(["welcome", "auth", "onboarding"].includes(route) ? "welcome" : "today");
  }, [go, route]);
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (route === "welcome" || route === "today") return false;
        home();
        return true;
      },
    );
    return () => subscription.remove();
  }, [home, route]);
  const account = useQuery({
    queryKey: ["account-profile"],
    queryFn: () => learningClient.getAccountProfile(),
    enabled: route === "settings" || route === "today",
  });
  const activeSession = useQuery({
    queryKey: ["active-session"],
    queryFn: async () => (await learningClient.getActiveSession?.()) ?? null,
    enabled: route === "today",
  });
  const [settingsError, setSettingsError] = useState(false);
  useEffect(() => {
    if (route !== "settings" || !usingHttpApi) return;
    let active = true;
    setSettingsError(false);
    void learningClient
      .getSettings?.()
      .then((settings) => {
        if (!active) return;
        if (!settings) return;
        setGoal(settings.goal);
        setCefr(settings.cefr);
        setLearnerLanguage(settings.learnerLanguage);
      })
      .catch(() => {
        if (active) setSettingsError(true);
      });
    return () => {
      active = false;
    };
  }, [route]);
  const authenticate = (mode: "signIn" | "signUp") => {
    if (busy.isPending) return;
    Keyboard.dismiss();
    setAuthError("");
    busy.mutate(
      async () => {
        await learningClient[mode]({ email: email.trim(), password });
      },
      {
        onSuccess: () => {
          setAuthenticated(true);
          setPassword("");
          void learningClient
            .getSettings?.()
            .then(async (settings) => {
              if (!settings) {
                go("onboarding");
                return;
              }
              setGoal(settings.goal);
              setCefr(settings.cefr);
              setLearnerLanguage(settings.learnerLanguage);
              const next = settings.hasBaseline ? "today" : "baseline";
              await learningClient.checkpoint?.(next);
              go(next);
            })
            .catch(() => {
              setAuthError(
                "Dein Lernprofil konnte gerade nicht geladen werden. Bitte versuche es erneut.",
              );
              go("auth");
            });
        },
        onError: (error) => {
          setAuthError(authErrorMessage(error, mode));
        },
      },
    );
  };
  const openVoice = async (id: string, scenarioKey = sessionScenarioKey) => {
    const navigation = navigationVersion.current;
    setVoiceError("");
    setVoiceConnected(false);
    await realtime.current?.close();
    const { RealtimeTransport: NativeRealtimeTransport } =
      await import("../src/realtime-transport");
    if (navigation !== navigationVersion.current) return;
    const speech = new RealtimeSpeechTracker();
    let pendingSpeech = Promise.resolve();
    const transport = new NativeRealtimeTransport(
      (sdpOffer) => learningClient.initializeRealtime(id, sdpOffer),
      {
        onState: (state) => {
          if (navigation !== navigationVersion.current) return;
          setVoiceConnected(state === "connected");
          if (state === "reconnecting") dispatch({ type: "NETWORK_LOST" });
          if (state === "error") dispatch({ type: "FAILED" });
          if (state === "connected") {
            setMicrophoneEnabled(true);
            dispatch({ type: "START_LISTENING" });
          }
        },
        onEvent: (event) => {
          if (navigation !== navigationVersion.current) return;
          if (event.type === "response.created") setVoiceError("");
          const responseProblem = realtimeResponseProblem(event);
          if (responseProblem)
            setVoiceError(voiceErrorMessage(new Error(responseProblem)));
          // response.done ends generation, not playback. Keep the connection
          // and buffered audio alive until output_audio_buffer.stopped.
          if (event.type === "input_audio_buffer.speech_started")
            dispatch({ type: "START_LISTENING" });
          const utterance = speech.receive(event);
          if (utterance) {
            // Append text without treating a client event as a completed learning turn.
            dispatch({
              type: "RECEIVE_SPEECH",
              transcript: utterance.transcript,
            });
            pendingSpeech = pendingSpeech
              .then(async () => {
                const count = await learningClient.submitRecordedSpeech!(
                  id,
                  utterance.transcript,
                  utterance.speechMs,
                );
                dispatch({
                  type: "SERVER_TURN_COUNT",
                  meaningfulSpokenTurns: count,
                });
              })
              .catch((error) => {
                setVoiceError(voiceErrorMessage(error));
                dispatch({ type: "FAILED" });
              });
          }
          if (
            event.type === "response.output_audio_transcript.done" &&
            typeof event.transcript === "string"
          )
            dispatch({ type: "AI_RESPONDED", transcript: event.transcript });
          if (event.type === "output_audio_buffer.stopped")
            dispatch({ type: "AI_FINISHED" });
        },
        onError: (error) => {
          if (navigation !== navigationVersion.current) return;
          setVoiceError(voiceErrorMessage(error));
          dispatch({ type: "FAILED" });
        },
      },
      scenarioBriefings[scenarioKey]!.completionConditions.maxDurationSeconds *
        1000,
    );
    realtime.current = transport;
    await transport.connect();
  };
  const connectRealtime = () =>
    busy.mutate(async () => {
      try {
        await openVoice(sessionId);
      } catch (error) {
        setVoiceError(voiceErrorMessage(error));
      }
    });
  const startSession = (
    intent: "new" | "resume" = "new",
    replaceSessionId?: string,
  ) => {
    if (busy.isPending) return;
    const navigation = navigationVersion.current;
    setVoiceError("");
    busy.mutate(async () => {
      try {
        const chosenKey =
          selectedScenario?.scenarioKey ??
          mission.data?.scenarioKey ??
          "housing.viewing_apartment";
        if (!scenarioBriefings[chosenKey])
          throw new Error("scenario_unavailable");
        const result = await launchSession(
          learningClient,
          chosenKey,
          intent,
          replaceSessionId,
          () => navigation === navigationVersion.current,
        );
        if (!result || navigation !== navigationVersion.current) return;
        if (result.kind === "conflict") {
          setLaunchConflict(result.active);
          return;
        }
        if (result.kind === "retry") {
          const savedFeedback = await learningClient.getFeedback(
            result.active.id,
          );
          if (navigation !== navigationVersion.current) return;
          setSessionId(result.active.id);
          setSessionScenarioKey(result.active.scenarioKey);
          setFeedback(savedFeedback);
          go("retry");
          return;
        }
        const { id, scenarioKey: key, spokenTurns } = result;
        setSessionScenarioKey(key);
        setSessionId(id);
        setFeedback(null);
        dispatch({
          type: "RESET",
          minSpokenTurns:
            scenarioBriefings[key]!.completionConditions
              .minMeaningfulSpokenTurns,
        });
        dispatch({
          type: "SERVER_TURN_COUNT",
          meaningfulSpokenTurns: spokenTurns,
        });
        if (intent === "new") setPreparedScenario(null);
        void queryClient.invalidateQueries({ queryKey: ["active-session"] });
        go("session");
        if (usingHttpApi) await openVoice(id, key);
      } catch (error) {
        setVoiceError(voiceErrorMessage(error));
      }
    });
  };
  const record = () => {
    if (usingHttpApi) {
      if (!voiceConnected) {
        connectRealtime();
        return;
      }
      const enabled = !microphoneEnabled;
      realtime.current?.setMicrophoneEnabled(enabled);
      setMicrophoneEnabled(enabled);
      dispatch({ type: enabled ? "START_LISTENING" : "PAUSE" });
      return;
    }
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
        auth: "Anmelden",
        onboarding: "Dein Lernziel",
        baseline: "Sprechprobe",
        today: "Heute",
        practice: "Üben",
        briefing: "Vorbereitung",
        vocabulary: "Wörter & Sätze",
        session: briefing?.titleDe ?? "Rollenspiel",
        feedback: "Dein Feedback",
        retry: "Noch einmal anwenden",
        review: "Review",
        progress: "Fortschritt",
        settings: "Einstellungen",
      })[route],
    [route, briefing],
  );

  if (restoring || restoreError)
    return (
      <SafeAreaView
        style={{
          flex: 1,
          justifyContent: "center",
          padding: 24,
          backgroundColor: colors.cream,
        }}
      >
        {restoring ? (
          <ActivityIndicator accessibilityLabel="Anmeldung wird wiederhergestellt" />
        ) : (
          <>
            <Text style={styles.lead}>
              Deine Anmeldung konnte gerade nicht wiederhergestellt werden.
              Prüfe deine Internetverbindung und versuche es erneut.
            </Text>
            <Button
              title="Erneut versuchen"
              onPress={() => setRestoreAttempt((value) => value + 1)}
            />
          </>
        )}
      </SafeAreaView>
    );
  return (
    <SafeAreaView
      style={styles.safe}
      edges={["top", "right", "bottom", "left"]}
    >
      <Header title={screenTitle} route={route} go={go} home={home} />
      <KeyboardAvoidingView
        style={styles.keyboardAvoider}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={
            Platform.OS === "ios" ? "interactive" : "on-drag"
          }
          contentInsetAdjustmentBehavior="never"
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
                onPress={() => {
                  if (authenticated) go("onboarding");
                  else if (usingHttpApi) go("auth");
                  else
                    busy.mutate(async () => {
                      await learningClient.signIn({
                        email: "demo@example.test",
                        password: "demo-password",
                      });
                      setAuthenticated(true);
                      go("onboarding");
                    });
                }}
              />
              <Text style={styles.privacy}>
                Privat und lernorientiert · Rohaufnahmen werden standardmäßig am
                nächsten Kalendertag gelöscht.
              </Text>
            </>
          )}

          {route === "auth" && (
            <>
              <Text style={styles.kicker}>DEIN KONTO</Text>
              <Text style={styles.heroSmall}>
                Weiter mit deinem Lernprofil.
              </Text>
              <Text style={styles.lead}>
                Melde dich an, damit Fortschritt, Feedback und Wiederholungen
                sicher deinem Konto zugeordnet werden.
              </Text>
              <Text style={styles.label}>E-Mail</Text>
              <TextInput
                ref={emailInput}
                accessibilityLabel="E-Mail"
                testID="auth-email"
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                value={email}
                editable={!busy.isPending}
                onChangeText={(value) => {
                  setEmail(value);
                  setAuthError("");
                }}
                placeholder="name@beispiel.de"
                style={styles.input}
              />
              <Text style={styles.label}>Passwort</Text>
              <TextInput
                accessibilityLabel="Passwort"
                testID="auth-password"
                autoCapitalize="none"
                autoComplete="password"
                secureTextEntry
                value={password}
                editable={!busy.isPending}
                onChangeText={(value) => {
                  setPassword(value);
                  setAuthError("");
                }}
                placeholder="Mindestens 6 Zeichen"
                style={styles.input}
              />
              {authError ? (
                <>
                  <Text accessibilityRole="alert" style={styles.authError}>
                    {authError}
                  </Text>
                  <Button
                    testID="auth-change-email"
                    title="Andere E-Mail verwenden"
                    secondary
                    disabled={busy.isPending}
                    onPress={() => {
                      setEmail("");
                      setAuthError("");
                      busy.reset();
                      emailInput.current?.focus();
                    }}
                  />
                </>
              ) : null}
              <Button
                testID="auth-sign-in"
                title="Anmelden"
                disabled={
                  busy.isPending ||
                  !emailPattern.test(email.trim()) ||
                  password.length < 6
                }
                onPress={() => authenticate("signIn")}
              />
              <Button
                testID="auth-sign-up"
                title="Konto erstellen"
                secondary
                disabled={
                  busy.isPending ||
                  !emailPattern.test(email.trim()) ||
                  password.length < 6
                }
                onPress={() => authenticate("signUp")}
              />
              <Text style={styles.privacy}>
                Das Passwort wird direkt an Supabase Auth übertragen und nicht
                in der App-Konfiguration gespeichert.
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
              <Text style={styles.label}>Andere Sprache</Text>
              <View style={styles.chips}>
                {additionalLearnerLanguages.map(([tag, label]) => (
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
              <Button
                title="Weiter zur Sprechprobe"
                disabled={!languageTagPattern.test(learnerLanguage)}
                onPress={() =>
                  busy.mutate(async () => {
                    setBaselineFromSettings(false);
                    await learningClient.onboard({
                      goal,
                      cefr,
                      learnerLanguage,
                    });
                    await learningClient.checkpoint?.("baseline");
                    go("baseline");
                  })
                }
              />
            </>
          )}

          {route === "baseline" && (
            <>
              {!baselineFromSettings && (
                <Text style={styles.kicker}>SCHRITT 2 VON 2</Text>
              )}
              <Text style={styles.heroSmall}>Eine kurze Sprechprobe</Text>
              <Text style={styles.lead}>
                Erzähle auf Deutsch, warum du lernst und welche Alltagssituation
                dir schwerfällt. Diese erste Einschätzung bleibt bewusst
                vorläufig.
              </Text>
              {usingHttpApi ? (
                <VoiceSample
                  onContinue={async () => {
                    // A local microphone check has no server-verified speech evidence.
                    await learningClient.submitBaseline(0);
                    if (!baselineFromSettings)
                      await learningClient.checkpoint?.("today");
                    await queryClient.invalidateQueries();
                    go(baselineFromSettings ? "settings" : "today");
                  }}
                />
              ) : (
                <>
                  {" "}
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
                        if (!baselineFromSettings)
                          await learningClient.checkpoint?.("today");
                        go(baselineFromSettings ? "settings" : "today");
                      })
                    }
                  />
                </>
              )}
            </>
          )}

          {route === "today" &&
            (mission.isLoading ? (
              <ActivityIndicator />
            ) : (
              <>
                <Text style={styles.kicker}>
                  {account.data?.firstName
                    ? `Hallo ${account.data.firstName}`
                    : "Guten Tag"}{" "}
                  👋
                </Text>
                <Text style={styles.muted}>Deutsch sprechen, jeden Tag.</Text>
                <Text style={styles.heroSmall}>Heute reichen 8 Minuten.</Text>
                {activeSession.data && (
                  <Card>
                    <Text style={styles.cardTitle}>
                      {activeSession.data.state === "retry_active"
                        ? "Offene Wiederholung"
                        : "Offenes Gespräch"}
                    </Text>
                    <Text style={styles.muted}>
                      {activeSession.data.state === "retry_active"
                        ? "Deine Wiederholung wartet auf dich."
                        : "Mach dort weiter, wo du aufgehört hast."}
                    </Text>
                    <Button
                      testID="resume-session"
                      title={
                        activeSession.data.state === "retry_active"
                          ? "Wiederholung fortsetzen"
                          : "Gespräch fortsetzen"
                      }
                      disabled={busy.isPending}
                      onPress={() => startSession("resume")}
                    />
                  </Card>
                )}
                {voiceError ? (
                  <Text accessibilityRole="alert" style={styles.authError}>
                    {voiceError}
                  </Text>
                ) : null}
                <Card>
                  <Text style={styles.eyebrow}>FÜR DICH EMPFOHLEN</Text>
                  <Text style={styles.cardTitle}>{mission.data?.title}</Text>
                  <Text style={styles.meta}>
                    {mission.data?.cefr ?? "B1"} · {mission.data?.domain ?? ""}{" "}
                    · {mission.data?.estimatedMinutes} Min.
                  </Text>
                  <View style={styles.reason}>
                    <Text style={styles.reasonTitle}>Warum das?</Text>
                    <Text style={styles.muted}>{mission.data?.reason}</Text>
                  </View>
                  <Button
                    testID="open-mission"
                    title="Sprechen starten"
                    onPress={() => {
                      setSelectedScenario(null);
                      go("briefing");
                    }}
                  />
                </Card>
                <Text style={styles.sectionTitle}>Diese Woche</Text>
                <Text style={styles.muted}>
                  Deine Sprechzeit erscheint nach der ersten Übung im
                  Fortschritt.
                </Text>
              </>
            ))}

          {route === "settings" && (
            <>
              <Text style={styles.kicker}>LERNPROFIL</Text>
              <Text style={styles.heroSmall}>Deine Einstellungen</Text>
              <Card>
                <Text style={styles.cardTitle}>Dein Konto</Text>
                <Text style={styles.muted}>Angemeldet als</Text>
                {account.isLoading ? (
                  <ActivityIndicator accessibilityLabel="Konto wird geladen" />
                ) : account.isError ? (
                  <>
                    <Text accessibilityRole="alert" style={styles.muted}>
                      Deine E-Mail-Adresse konnte nicht geladen werden.
                    </Text>
                    <Button
                      secondary
                      title="Konto erneut laden"
                      onPress={() => void account.refetch()}
                    />
                  </>
                ) : (
                  <Text
                    selectable
                    testID="account-email"
                    style={styles.cardText}
                  >
                    {account.data?.email ?? "Keine E-Mail-Adresse hinterlegt"}
                  </Text>
                )}
              </Card>
              {settingsError && (
                <Text accessibilityRole="alert" style={styles.authError}>
                  Dein Lernprofil konnte nicht geladen werden. Bitte öffne die
                  Einstellungen erneut.
                </Text>
              )}
              <Text style={styles.label}>Lernziel</Text>
              <View style={styles.chips}>
                {[
                  ["daily_life", "Alltag"],
                  ["work", "Arbeit"],
                  ["confidence", "Sicherheit"],
                ].map(([key, label]) => (
                  <Pressable
                    key={key}
                    onPress={() => {
                      setGoal(key!);
                      setSettingsSaved(false);
                    }}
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
                    onPress={() => {
                      setCefr(value);
                      setSettingsSaved(false);
                    }}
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
                {[...learnerLanguages, ...additionalLearnerLanguages].map(
                  ([tag, label]) => (
                    <Pressable
                      key={tag}
                      onPress={() => {
                        setLearnerLanguage(tag);
                        setSettingsSaved(false);
                      }}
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
                  ),
                )}
              </View>
              <Button
                title={settingsSaved ? "Gespeichert" : "Änderungen speichern"}
                disabled={
                  busy.isPending || !languageTagPattern.test(learnerLanguage)
                }
                onPress={() =>
                  busy.mutate(async () => {
                    await learningClient.onboard({
                      goal,
                      cefr,
                      learnerLanguage,
                    });
                    setSettingsSaved(true);
                    await queryClient.invalidateQueries();
                  })
                }
              />
              <Button
                title="Sprechprobe erneut machen"
                secondary
                onPress={() => {
                  setBaselineFromSettings(true);
                  go("baseline");
                }}
              />
              {usingHttpApi && (
                <Button
                  testID="auth-sign-out"
                  title="Abmelden"
                  secondary
                  disabled={busy.isPending}
                  onPress={() =>
                    busy.mutate(async () => {
                      await learningClient.signOut?.();
                      await realtime.current?.close();
                      queryClient.clear();
                      setPassword("");
                      setEmail("");
                      setAuthenticated(false);
                      setSessionId("");
                      setFeedback(null);
                      setBaselineFromSettings(false);
                      go("auth");
                    })
                  }
                />
              )}
            </>
          )}

          {route === "practice" && (
            <>
              <Text style={styles.kicker}>SZENARIEN</Text>
              <Text style={styles.heroSmall}>
                Wofür möchtest du heute sicherer werden?
              </Text>
              <Text style={styles.lead}>
                Realistische Gespräche, passend zu deinem Niveau.
              </Text>
              <View style={styles.chips}>
                {["Für dich", "Alltag", "Arbeit", "Wohnen"].map(
                  (label, index) => (
                    <View
                      key={label}
                      style={[styles.chip, index === 0 && styles.chipActive]}
                    >
                      <Text
                        style={
                          index === 0 ? styles.chipTextActive : styles.chipText
                        }
                      >
                        {label}
                      </Text>
                    </View>
                  ),
                )}
              </View>
              {recommendations.isLoading ? (
                <ActivityIndicator />
              ) : recommendations.isError ? (
                <Card>
                  <Text style={styles.cardTitle}>
                    Übungen konnten nicht geladen werden.
                  </Text>
                  <Button
                    title="Noch einmal versuchen"
                    onPress={() => void recommendations.refetch()}
                  />
                </Card>
              ) : recommendations.data?.length ? (
                recommendations.data.map((item, index) => (
                  <Pressable
                    key={item.scenarioKey}
                    onPress={() => {
                      setSelectedScenario(item);
                      go("briefing");
                    }}
                    style={({ pressed }) => [
                      styles.scenarioCard,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.scenarioTop}>
                      <View style={styles.domainPill}>
                        <Text style={styles.domainPillText}>{item.domain}</Text>
                      </View>
                      {index === 0 && (
                        <Text style={styles.fitLabel}>GUTE WAHL</Text>
                      )}
                    </View>
                    <Text style={styles.cardTitle}>{item.title}</Text>
                    <Text style={styles.meta}>
                      {item.cefrMin}
                      {item.cefrMax !== item.cefrMin
                        ? `–${item.cefrMax}`
                        : ""}{" "}
                      · {item.estimatedMinutes} Min. · Sprechen
                    </Text>
                    <View style={styles.quickRow}>
                      <Text style={styles.muted}>
                        Trainiert ein konkretes Gesprächsziel
                      </Text>
                      <Text style={styles.chevron}>›</Text>
                    </View>
                  </Pressable>
                ))
              ) : (
                <Card>
                  <Text style={styles.cardTitle}>Noch keine Empfehlungen</Text>
                  <Text style={styles.muted}>
                    Sobald dein Lernprofil bereit ist, erscheinen hier passende
                    Szenarien.
                  </Text>
                </Card>
              )}
            </>
          )}

          {route === "vocabulary" && briefing && (
            <VocabularyPractice
              key={briefing.scenarioKey}
              scenarioKey={briefing.scenarioKey}
              language={learnerLanguage}
              onComplete={() => {
                setPreparedScenario(briefing.scenarioKey);
                go("briefing");
              }}
            />
          )}
          {route === "briefing" && (
            <>
              <Text style={styles.meta}>
                {(
                  selectedScenario?.domain ??
                  mission.data?.domain ??
                  "WOHNEN"
                ).toUpperCase()}{" "}
                · {selectedScenario?.cefrMin ?? mission.data?.cefr ?? "B1"} ·{" "}
                {selectedScenario?.estimatedMinutes ??
                  mission.data?.estimatedMinutes ??
                  8}{" "}
                MIN.
              </Text>
              <Text style={styles.heroSmall}>
                {selectedScenario?.title ??
                  mission.data?.title ??
                  "Wohnungsbesichtigung"}
              </Text>
              <Card>
                <Text style={styles.label}>Du</Text>
                <Text style={styles.cardText}>
                  {briefing?.learnerRole ?? "Deine Rolle im Szenario"}
                </Text>
                <Text style={styles.label}>AI</Text>
                <Text style={styles.cardText}>
                  {briefing?.tutorRole ?? "Dein Gesprächspartner"}
                </Text>
              </Card>
              <Text style={styles.sectionTitle}>Deine Aufgabe</Text>
              {(
                briefing?.objectives.map(
                  (item) =>
                    item.localizedText?.[learnerLanguage] ?? item.description,
                ) ?? []
              ).map((item) => (
                <Text key={item} style={styles.check}>
                  ✓ {item}
                </Text>
              ))}
              {usingHttpApi && (
                <Text style={styles.muted}>
                  Beim Start wird dein Mikrofon für das Live-Gespräch mit dem
                  Sprachdienst verbunden.
                </Text>
              )}
              {voiceError ? (
                <Text accessibilityRole="alert" style={styles.authError}>
                  {voiceError}
                </Text>
              ) : null}
              {launchConflict && (
                <Card>
                  <Text style={styles.cardTitle}>
                    Du hast noch eine offene Übung
                  </Text>
                  <Text style={styles.cardText}>
                    {launchConflict.state === "retry_active"
                      ? "Dein letztes Gespräch ist beendet. Offen ist noch die Wiederholung aus dem Feedback."
                      : "Ein früheres Rollenspiel ist noch nicht beendet."}{" "}
                    Für ein neues Rollenspiel musst du die offene Übung
                    abbrechen. Sie wird nicht als abgeschlossen gewertet.
                  </Text>
                  <Button
                    testID="continue-existing"
                    title={
                      launchConflict.state === "retry_active"
                        ? "Zur offenen Wiederholung"
                        : "Offenes Gespräch fortsetzen"
                    }
                    disabled={busy.isPending}
                    onPress={() => startSession("resume")}
                  />
                  <Button
                    testID="replace-session"
                    secondary
                    title="Offene Übung abbrechen und neues Rollenspiel starten"
                    disabled={busy.isPending}
                    onPress={() => startSession("new", launchConflict.id)}
                  />
                </Card>
              )}
              {!launchConflict && (
                <Button
                  testID={
                    preparedScenario === briefing?.scenarioKey
                      ? "start-session"
                      : "prepare-vocabulary"
                  }
                  title={
                    busy.isPending
                      ? "Gespräch wird gestartet …"
                      : preparedScenario === briefing?.scenarioKey
                        ? "Rollenspiel starten"
                        : "Wörter & Sätze üben"
                  }
                  disabled={busy.isPending}
                  onPress={() => {
                    if (preparedScenario === briefing?.scenarioKey)
                      startSession();
                    else go("vocabulary");
                  }}
                />
              )}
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
                      ai_speaking: "Dein Gesprächspartner spricht",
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
              {voiceError ? (
                <Text accessibilityRole="alert" style={styles.authError}>
                  {voiceError}
                </Text>
              ) : null}
              <Button
                testID="record-turn"
                title={
                  usingHttpApi
                    ? busy.isPending
                      ? "Mikrofon wird verbunden …"
                      : !voiceConnected
                        ? "Mikrofon verbinden"
                        : microphoneEnabled
                          ? "Mikrofon pausieren"
                          : "Sprechen"
                    : session.voice === "listening"
                      ? "Aufnahme senden"
                      : "Sprechen"
                }
                onPress={record}
                disabled={
                  busy.isPending ||
                  (!usingHttpApi &&
                    !["ready", "listening"].includes(session.voice))
                }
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
                      setMicrophoneEnabled(resuming);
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
                      const navigation = navigationVersion.current;
                      await realtime.current?.close();
                      realtime.current = null;
                      const value =
                        await learningClient.completeRoleplay(sessionId);
                      setFeedback(value);
                      if (navigation === navigationVersion.current)
                        go("feedback");
                    })
                  }
                />
              </View>
              {session.voice === "error" && (
                <Button
                  title="Erneut versuchen"
                  disabled={busy.isPending}
                  onPress={
                    usingHttpApi
                      ? connectRealtime
                      : () => dispatch({ type: "RETRY" })
                  }
                />
              )}
            </>
          )}

          {route === "feedback" && feedback && (
            <>
              <Text style={styles.success}>
                {feedback.taskSuccess === "full"
                  ? "✓ Aufgabe geschafft"
                  : feedback.taskSuccess === "partial"
                    ? "Fast geschafft"
                    : feedback.taskSuccess === "not_achieved"
                      ? "Noch nicht ganz geschafft"
                      : "Ergebnis wird vorsichtig eingeordnet"}
              </Text>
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
              <Text style={styles.heroSmall}>
                Nutze die bessere Form selbst.
              </Text>
              <Card>
                <Text style={styles.cardTitle}>Deine Situation</Text>
                <Text style={styles.cardText}>{feedback.retryPrompt}</Text>
              </Card>
              {usingHttpApi ? (
                <SpokenRetryView
                  sessionId={sessionId}
                  scenarioKey={sessionScenarioKey}
                  onComplete={() => {
                    void queryClient.invalidateQueries();
                    go("review");
                  }}
                />
              ) : (
                <Button
                  testID="submit-retry"
                  title="Antwort simulieren (Testmodus)"
                  onPress={() =>
                    busy.mutate(async () => {
                      const ok = await learningClient.submitRetry(
                        sessionId,
                        "Ich interessiere mich für die Wohnung. Was ist der nächste Schritt?",
                        3000,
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
              )}
              <Text style={styles.muted}>
                Sprich passend zu deiner Situation. Deine Antwort wird erst nach
                der Aufnahme geprüft.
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
                    <Text style={styles.cardTitle}>
                      Heute ist nichts fällig.
                    </Text>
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
                        {Math.round(
                          progress.data.meaningfulSpeakingSeconds / 60,
                        )}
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
        {mainRoutes.some((item) => item.route === route) && (
          <BottomNav route={route} go={go} />
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.cream },
  keyboardAvoider: { flex: 1 },
  container: {
    padding: 20,
    gap: 16,
    paddingBottom: 110,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
  header: {
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 12,
    backgroundColor: colors.cream,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  headerTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  settingsButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  settingsIcon: { color: colors.green, fontSize: 24, fontWeight: "700" },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  brandButton: { minHeight: 44, flexShrink: 1, justifyContent: "center" },
  tagline: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  homeLink: { color: colors.green, fontSize: 14, fontWeight: "700" },
  brand: {
    color: colors.green,
    fontWeight: "900",
    letterSpacing: 0.5,
    fontSize: 21,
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
  authError: {
    color: colors.red,
    backgroundColor: "#f7e5e2",
    borderRadius: 12,
    padding: 12,
    lineHeight: 20,
  },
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
    borderColor: colors.line,
    shadowColor: "#173226",
    shadowOpacity: 0.05,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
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
  bottomNav: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    minHeight: 76,
    paddingBottom: 10,
    paddingTop: 8,
    paddingHorizontal: 10,
    flexDirection: "row",
    justifyContent: "space-around",
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  navItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    minHeight: 52,
  },
  navIcon: { color: colors.muted, fontSize: 22, lineHeight: 24 },
  navLabel: { color: colors.muted, fontSize: 11, fontWeight: "700" },
  navActive: { color: colors.greenDark },
  scenarioCard: {
    backgroundColor: colors.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 18,
    gap: 10,
  },
  scenarioTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  domainPill: {
    backgroundColor: colors.pale,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  domainPillText: { color: colors.greenDark, fontSize: 12, fontWeight: "800" },
  fitLabel: {
    color: colors.green,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1,
  },
  quickRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  chevron: {
    marginLeft: "auto",
    color: colors.green,
    fontSize: 28,
    lineHeight: 28,
  },
});
