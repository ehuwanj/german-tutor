import { useEffect, useMemo, useRef, useState } from "react";
import { requestRecordingPermissionsAsync } from "expo-audio";
import {
  ActivityIndicator,
  AppState,
  Pressable,
  Text,
  View,
  type ButtonProps,
} from "react-native";
import { learningClient } from "./learning-client";
import { scenarioBriefings } from "./scenario-briefings";
import { SpokenRetry, type RetryState } from "./spoken-retry";
import { voiceErrorMessage } from "./voice-errors";

function Button({ title, onPress, testID, color }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 52,
        padding: 14,
        borderRadius: 15,
        backgroundColor: color ?? "#176b4d",
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Text
        style={{
          color: "white",
          fontWeight: "800",
          fontSize: 16,
          textAlign: "center",
        }}
      >
        {title}
      </Text>
    </Pressable>
  );
}

export function SpokenRetryView({
  sessionId,
  scenarioKey,
  onComplete,
}: {
  sessionId: string;
  scenarioKey: string;
  onComplete: () => void;
}) {
  const [state, setState] = useState<RetryState>({
    phase: "idle",
    transcript: "",
    speechMs: 0,
  });
  const [permissionPending, setPermissionPending] = useState(false);
  const [permissionError, setPermissionError] = useState<unknown>();
  const mounted = useRef(true);
  const requestingPermission = useRef(false);
  const foreground = useRef<(() => void) | undefined>(undefined);
  const retry = useMemo(
    () =>
      new SpokenRetry(
        async (callbacks) => {
          const { RealtimeTransport } = await import("./realtime-transport");
          return new RealtimeTransport(
            (offer) => learningClient.initializeRealtime(sessionId, offer),
            callbacks,
            scenarioBriefings[scenarioKey]!.completionConditions
              .maxDurationSeconds * 1000,
          );
        },
        (transcript, speechMs) =>
          learningClient.submitRetry(sessionId, transcript, speechMs),
        setState,
      ),
    [sessionId, scenarioKey],
  );
  useEffect(() => {
    mounted.current = true;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        foreground.current?.();
        foreground.current = undefined;
      } else if (!requestingPermission.current) retry.interrupt();
    });
    return () => {
      mounted.current = false;
      foreground.current?.();
      foreground.current = undefined;
      subscription.remove();
      void retry.close();
    };
  }, [retry]);
  async function startRecording() {
    if (requestingPermission.current) return;
    requestingPermission.current = true;
    setPermissionPending(true);
    setPermissionError(undefined);
    try {
      // Ask before starting the transport: the system permission dialog may
      // temporarily background the activity, but it is not a cancelled recording.
      const permission = await requestRecordingPermissionsAsync();
      if (!mounted.current) return;
      if (!permission.granted) throw new Error("microphone_permission_denied");
      if (AppState.currentState !== "active")
        await new Promise<void>((resolve) => {
          foreground.current = resolve;
        });
      if (!mounted.current) return;
      requestingPermission.current = false;
      await retry.start();
    } catch (error) {
      if (mounted.current) setPermissionError(error);
    } finally {
      requestingPermission.current = false;
      if (mounted.current) setPermissionPending(false);
    }
  }
  const labels: Record<RetryState["phase"], string> = {
    idle: "Sprich deine Antwort und beende danach die Aufnahme.",
    connecting: "Mikrofon wird verbunden …",
    recording: "Mikrofon an – sprich jetzt deine Antwort.",
    processing: "Deine Aufnahme wird noch erkannt …",
    ready: "Deine Antwort ist bereit. Du kannst sie jetzt prüfen lassen.",
    submitting: "Deine Antwort wird geprüft …",
    success: "Gut angewendet. Deine Wiederholung wurde gespeichert.",
    retry:
      "Noch nicht ganz. Schau dir die Situation noch einmal an und versuche es erneut.",
    error: "Die Aufnahme wurde nicht abgeschlossen.",
  };
  return (
    <View style={{ gap: 16 }}>
      <Text accessibilityLiveRegion="polite">
        {permissionPending && state.phase === "idle"
          ? "Mikrofonfreigabe wird geprüft …"
          : labels[state.phase]}
      </Text>
      {state.error || permissionError ? (
        <Text accessibilityRole="alert" style={{ color: "#a4433d" }}>
          {voiceErrorMessage(permissionError ?? state.error)}
        </Text>
      ) : null}
      {state.transcript ? (
        <View
          style={{
            backgroundColor: "#e5f2ea",
            padding: 16,
            borderRadius: 12,
            gap: 8,
          }}
        >
          <Text style={{ fontWeight: "700" }}>Deine Antwort</Text>
          <Text selectable>{state.transcript}</Text>
        </View>
      ) : null}
      {["connecting", "processing", "submitting"].includes(state.phase) && (
        <ActivityIndicator accessibilityLabel={labels[state.phase]} />
      )}
      {!permissionPending &&
        ["idle", "ready", "retry", "error"].includes(state.phase) && (
          <Button
            color="#176b4d"
            testID="record-retry"
            title={
              state.phase === "idle"
                ? "Antwort sprechen"
                : "Noch einmal aufnehmen"
            }
            onPress={() => void startRecording()}
          />
        )}
      {state.phase === "recording" && (
        <Button
          color="#176b4d"
          testID="stop-retry"
          title="Aufnahme beenden"
          onPress={() => retry.stop()}
        />
      )}
      {state.phase === "ready" && (
        <Button
          color="#176b4d"
          testID="submit-retry"
          title="Antwort prüfen"
          onPress={() => void retry.submit()}
        />
      )}
      {state.phase === "success" && (
        <Button color="#176b4d" title="Zum Review" onPress={onComplete} />
      )}
    </View>
  );
}
