import { learningRulesV1 } from "../../../packages/domain/src/rules/config";

/** Uses provider voice activity boundaries, never transcription latency. */
export class RealtimeSpeechTracker {
  private starts = new Map<string, number>();
  private durations = new Map<string, number>();
  private delivered = new Set<string>();
  receive(
    event: Record<string, unknown>,
  ): { transcript: string; speechMs: number } | undefined {
    const id = typeof event.item_id === "string" ? event.item_id : "";
    if (!id) return;
    if (
      event.type === "input_audio_buffer.speech_started" &&
      typeof event.audio_start_ms === "number"
    )
      this.starts.set(id, event.audio_start_ms);
    if (
      event.type === "input_audio_buffer.speech_stopped" &&
      typeof event.audio_end_ms === "number"
    ) {
      const start = this.starts.get(id);
      this.durations.set(
        id,
        start === undefined
          ? 0
          : Math.min(
              learningRulesV1.utterance.perUtteranceCapMs,
              Math.max(0, event.audio_end_ms - start),
            ),
      );
      this.starts.delete(id);
    }
    if (
      event.type === "conversation.item.input_audio_transcription.completed" &&
      typeof event.transcript === "string" &&
      !this.delivered.has(id)
    ) {
      this.delivered.add(id);
      const speechMs = this.durations.get(id) ?? 0;
      this.durations.delete(id);
      return { transcript: event.transcript, speechMs };
    }
  }
}
