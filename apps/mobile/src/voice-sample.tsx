import { useEffect, useRef, useState } from "react";
import { AppState, Button, Linking, Text, View } from "react-native";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { File } from "expo-file-system";

/** Local microphone check. Recording duration is not evidence of learner speech. */
export function VoiceSample({
  onContinue,
}: {
  onContinue: () => Promise<void>;
}) {
  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });
  const status = useAudioRecorderState(recorder);
  const player = useAudioPlayer();
  const files = useRef(new Set<string>());
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        player.pause();
        if (recorder.isRecording) void recorder.stop().catch(() => undefined);
      }
    });
    const captured = files.current;
    return () => {
      subscription.remove();
      for (const uri of captured) {
        const file = new File(uri);
        if (file.exists) file.delete();
      }
    };
  }, [recorder, player]);
  async function toggle() {
    setPending(true);
    setError("");
    try {
      if (recorder.isRecording) {
        await recorder.stop();
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        });
        if (!recorder.uri) throw new Error();
        files.current.add(recorder.uri);
        player.replace(recorder.uri);
        setReady(true);
      } else {
        const permission = await requestRecordingPermissionsAsync();
        if (!permission.granted) {
          setDenied(true);
          return;
        }
        setDenied(false);
        setReady(false);
        player.pause();
        await setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
        });
        await recorder.prepareToRecordAsync();
        if (recorder.uri) files.current.add(recorder.uri);
        recorder.record();
      }
    } catch {
      setError(
        "Die Aufnahme konnte nicht gestartet oder gespeichert werden. Bitte versuche es erneut.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <View style={{ gap: 16 }}>
      <Text>
        Prüfe dein Mikrofon: Sprich ein paar Sätze auf Deutsch und höre dir die
        Aufnahme an. Deine Lernrückmeldung entsteht anschließend im Rollenspiel.
      </Text>
      <Text accessibilityLiveRegion="polite">
        {status.isRecording
          ? `Aufnahme läuft · ${Math.floor(status.durationMillis / 1000)} Sek.`
          : ready
            ? "Aufnahme bereit"
            : "Mikrofon bereit"}
      </Text>
      {status.isRecording && (
        <Text>
          Pegel:{" "}
          {status.metering === undefined
            ? "wird gemessen"
            : `${Math.round(status.metering)} dB`}
        </Text>
      )}
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      {denied && (
        <>
          <Text>Bitte erlaube VMate den Mikrofonzugriff.</Text>
          <Button
            title="Einstellungen öffnen"
            onPress={() => void Linking.openSettings()}
          />
        </>
      )}
      <Button
        testID="sample-record"
        title={
          status.isRecording ? "Aufnahme stoppen" : "Sprechprobe aufnehmen"
        }
        disabled={pending}
        onPress={() => void toggle()}
      />
      {ready && (
        <Button
          testID="sample-play"
          title="Aufnahme anhören"
          onPress={() => {
            void player.seekTo(0).then(() => player.play());
          }}
        />
      )}
      <Button
        testID="complete-baseline"
        title="Weiter zum Rollenspiel"
        disabled={pending || status.isRecording || !ready}
        onPress={() => {
          player.pause();
          setPending(true);
          setError("");
          void onContinue()
            .catch(() =>
              setError("Bitte prüfe deine Verbindung und versuche es erneut."),
            )
            .finally(() => setPending(false));
        }}
      />
      <Text>
        Diese Mikrofonprobe bleibt auf deinem Gerät und wird beim Verlassen
        dieser Seite gelöscht.
      </Text>
    </View>
  );
}
