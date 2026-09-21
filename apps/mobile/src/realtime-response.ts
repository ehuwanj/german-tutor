/** Classify completion without treating generation end as playback end. */
export function realtimeResponseProblem(
  event: Record<string, unknown>,
): string | undefined {
  if (event.type !== "response.done") return;
  const response = event.response;
  if (typeof response !== "object" || response === null) return;
  const { status, status_details: details } = response as Record<
    string,
    unknown
  >;
  if (status === "incomplete") {
    const reason =
      typeof details === "object" && details !== null
        ? (details as Record<string, unknown>).reason
        : undefined;
    return reason === "max_output_tokens"
      ? "voice_response_limit"
      : "voice_response_incomplete";
  }
  if (status === "failed") return "voice_response_failed";
  // Normal barge-in/cancellation is not a connection failure.
  return;
}
