export function authErrorMessage(
  error: unknown,
  mode: "signIn" | "signUp",
): string {
  const code = error instanceof Error ? error.message : "auth_failed";
  switch (code) {
    case "email_exists":
    case "user_already_exists":
      return "Diese E-Mail-Adresse ist bereits registriert. Melde dich an oder verwende eine andere E-Mail-Adresse.";
    case "email_confirmation_required":
    case "email_not_confirmed":
      return "Bitte bestätige zuerst deine E-Mail-Adresse über den Link in der Bestätigungs-E-Mail und melde dich danach an.";
    case "invalid_credentials":
      return "E-Mail-Adresse oder Passwort ist falsch. Prüfe deine Angaben und versuche es erneut.";
    case "weak_password":
      return "Das Passwort ist zu schwach. Wähle ein stärkeres Passwort und versuche es erneut.";
    case "email_address_invalid":
      return "Bitte gib eine gültige E-Mail-Adresse ein.";
    case "over_request_rate_limit":
    case "over_email_send_rate_limit":
      return "Zu viele Versuche. Bitte warte einen Moment und versuche es erneut.";
    default:
      return mode === "signUp"
        ? "Das Konto konnte nicht erstellt werden. Prüfe deine Angaben und die Verbindung und versuche es erneut."
        : "Anmeldung nicht möglich. Prüfe E-Mail, Passwort und Verbindung und versuche es erneut.";
  }
}
