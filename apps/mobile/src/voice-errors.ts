export function voiceErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message === "active_retry_exists")
    return "Eine vorherige Übung wartet noch auf deine Wiederholung. Bitte schließe diese Übung zuerst ab.";
  if (/api_5\d\d/.test(message))
    return "Der Sprachdienst ist derzeit serverseitig nicht verfügbar. Bitte versuche es später erneut. Deine Übung bleibt gespeichert.";
  if (/permission|NotAllowed|denied/i.test(message))
    return "Bitte erlaube vmate den Mikrofonzugriff in den Android-Einstellungen und versuche es erneut.";
  if (/401|session_expired/.test(message))
    return "Deine Anmeldung ist abgelaufen. Bitte melde dich erneut an.";
  if (/429|rate_limit/.test(message))
    return "Der Sprachdienst ist gerade ausgelastet. Bitte versuche es gleich noch einmal.";
  return "Das Gespräch konnte nicht gestartet werden. Prüfe deine Internetverbindung und versuche es erneut.";
}
