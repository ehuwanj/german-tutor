export function voiceErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message === "voice_response_limit")
    return "Die Antwort wurde vorzeitig beendet. Bitte frage deinen Gesprächspartner, ob er den Satz vollständig wiederholen kann.";
  if (
    message === "voice_response_incomplete" ||
    message === "voice_response_failed"
  )
    return "Die Antwort konnte nicht vollständig erzeugt werden. Bitte versuche es noch einmal.";
  if (message === "session_no_longer_active")
    return "Diese Übung ist nicht mehr offen. Bitte wähle ein neues Rollenspiel.";
  if (message === "retry_no_speech")
    return "Es wurde keine Sprache erkannt. Bitte nimm deine Antwort noch einmal auf.";
  if (message === "retry_interrupted")
    return "Die Aufnahme wurde beim Verlassen der App gestoppt. Bitte starte sie erneut.";
  if (message.startsWith("retry_transcription"))
    return "Deine Antwort konnte nicht erkannt werden. Bitte nimm sie noch einmal auf.";
  if (message === "active_retry_exists")
    return "Eine vorherige Übung wartet noch auf deine Wiederholung. Bitte schließe diese Übung zuerst ab.";
  if (/api_5\d\d/.test(message))
    return "Der Sprachdienst ist derzeit serverseitig nicht verfügbar. Bitte versuche es später erneut. Deine Übung bleibt gespeichert.";
  if (/permission|NotAllowed|denied/i.test(message))
    return "Bitte erlaube VMate den Mikrofonzugriff in den Geräteeinstellungen und versuche es erneut.";
  if (/401|session_expired/.test(message))
    return "Deine Anmeldung ist abgelaufen. Bitte melde dich erneut an.";
  if (/429|rate_limit/.test(message))
    return "Der Sprachdienst ist gerade ausgelastet. Bitte versuche es gleich noch einmal.";
  return "Das Gespräch konnte nicht gestartet werden. Prüfe deine Internetverbindung und versuche es erneut.";
}
