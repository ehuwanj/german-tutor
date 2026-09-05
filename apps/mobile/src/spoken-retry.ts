import { RealtimeSpeechTracker } from "./realtime-speech";
import type { RealtimeTransportCallbacks } from "./realtime-transport";

export type RetryState = {
  phase:
    | "idle"
    | "connecting"
    | "recording"
    | "processing"
    | "ready"
    | "submitting"
    | "success"
    | "retry"
    | "error";
  transcript: string;
  speechMs: number;
  error?: unknown;
};
export interface RetryTransport {
  connect(): Promise<void>;
  close(): Promise<void>;
  setMicrophoneEnabled(enabled: boolean): void;
  interrupt(): void;
}

/** Collects actual finalized speech; assessment and evidence remain server-owned. */
export class SpokenRetry {
  state: RetryState = { phase: "idle", transcript: "", speechMs: 0 };
  private transport: RetryTransport | undefined;
  private tracker = new RealtimeSpeechTracker();
  private pending = new Set<string>();
  private generation = 0;
  private timeout?: ReturnType<typeof setTimeout>;
  constructor(
    private readonly createTransport: (
      callbacks: RealtimeTransportCallbacks,
    ) => Promise<RetryTransport>,
    private readonly assess: (
      transcript: string,
      speechMs: number,
    ) => Promise<boolean>,
    private readonly changed: (state: RetryState) => void,
  ) {}
  private update(patch: Partial<RetryState>) {
    this.state = { ...this.state, ...patch };
    this.changed(this.state);
  }
  async start() {
    if (
      ["connecting", "recording", "processing", "submitting"].includes(
        this.state.phase,
      )
    )
      return;
    const closing = this.close();
    const generation = this.generation;
    await closing;
    if (generation !== this.generation) return;
    this.tracker = new RealtimeSpeechTracker();
    this.pending.clear();
    this.update({
      phase: "connecting",
      transcript: "",
      speechMs: 0,
      error: undefined,
    });
    try {
      const transport = await this.createTransport({
        onState: (state) => {
          if (generation !== this.generation) return;
          if (state === "connected") this.update({ phase: "recording" });
          if (
            state === "reconnecting" ||
            (state === "closed" &&
              ["recording", "processing"].includes(this.state.phase))
          )
            this.fail(new Error("voice_connection_closed"));
        },
        onError: (error) => {
          if (generation === this.generation) this.fail(error);
        },
        onEvent: (event) => {
          if (generation !== this.generation) return;
          // This is the learner's retry, so silence the roleplay response.
          if (event.type === "response.created") this.transport?.interrupt();
          if (!["recording", "processing"].includes(this.state.phase)) return;
          if (
            event.type === "conversation.item.input_audio_transcription.failed"
          ) {
            this.fail(new Error("retry_transcription_failed"));
            return;
          }
          if (
            event.type === "input_audio_buffer.speech_started" &&
            typeof event.item_id === "string"
          )
            this.pending.add(event.item_id);
          const utterance = this.tracker.receive(event);
          if (utterance) {
            this.pending.delete(String(event.item_id));
            this.update({
              transcript: [this.state.transcript, utterance.transcript.trim()]
                .filter(Boolean)
                .join(" "),
              speechMs: this.state.speechMs + utterance.speechMs,
            });
            if (this.state.phase === "processing") this.finish();
          }
        },
      });
      if (generation !== this.generation) {
        await transport.close();
        return;
      }
      this.transport = transport;
      await transport.connect();
      if (generation !== this.generation) await transport.close();
    } catch (error) {
      if (generation === this.generation) this.fail(error);
    }
  }
  stop() {
    if (this.state.phase !== "recording") return;
    this.transport?.setMicrophoneEnabled(false);
    this.update({ phase: "processing" });
    this.timeout = setTimeout(
      () => this.fail(new Error("retry_transcription_timeout")),
      15_000,
    );
    this.finish();
  }
  private finish() {
    if (this.pending.size) return;
    clearTimeout(this.timeout);
    if (!this.state.transcript.trim() || this.state.speechMs <= 0) {
      this.fail(new Error("retry_no_speech"));
      return;
    }
    this.update({ phase: "ready" });
    void this.close();
  }
  private fail(error: unknown) {
    this.update({ phase: "error", error });
    void this.close();
  }
  async submit() {
    if (this.state.phase !== "ready") return;
    const generation = this.generation;
    this.update({ phase: "submitting", error: undefined });
    try {
      const success = await this.assess(
        this.state.transcript,
        this.state.speechMs,
      );
      if (generation === this.generation)
        this.update({ phase: success ? "success" : "retry" });
    } catch (error) {
      if (generation === this.generation)
        this.update({ phase: "ready", error });
    }
  }
  async close() {
    this.generation++;
    clearTimeout(this.timeout);
    const transport = this.transport;
    this.transport = undefined;
    await transport?.close();
  }
  interrupt() {
    if (["connecting", "recording", "processing"].includes(this.state.phase))
      this.fail(new Error("retry_interrupted"));
  }
}
