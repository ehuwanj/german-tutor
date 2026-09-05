import { describe, expect, it, vi } from "vitest";
import { SpokenRetry } from "./spoken-retry";
import type { RealtimeTransportCallbacks } from "./realtime-transport";

function setup(result = true) {
  let callbacks: RealtimeTransportCallbacks;
  const transport = {
    connect: async () => callbacks.onState("connected"),
    close: vi.fn(async () => callbacks.onState("closed")),
    setMicrophoneEnabled: vi.fn(),
    interrupt: vi.fn(),
  };
  const assess = vi.fn(async () => result);
  const retry = new SpokenRetry(
    async (cb) => {
      callbacks = cb;
      return transport;
    },
    assess,
    vi.fn(),
  );
  const event = (value: Record<string, unknown>) => callbacks.onEvent(value);
  function speech(id: string, text: string, duration: number) {
    event({
      type: "input_audio_buffer.speech_started",
      item_id: id,
      audio_start_ms: 0,
    });
    event({
      type: "input_audio_buffer.speech_stopped",
      item_id: id,
      audio_end_ms: duration,
    });
    event({
      type: "conversation.item.input_audio_transcription.completed",
      item_id: id,
      transcript: text,
    });
  }
  return { retry, assess, transport, event, speech };
}
describe("spoken retry", () => {
  it("captures multiple actual sentences and submits measured speech only on request", async () => {
    const { retry, speech, assess, transport } = setup();
    await retry.start();
    expect(retry.state.phase).toBe("recording");
    expect(assess).not.toHaveBeenCalled();
    speech("a", "Ich möchte mich anmelden.", 2200);
    speech("b", "Welche Unterlagen brauche ich?", 2700);
    retry.stop();
    expect(retry.state.phase).toBe("ready");
    expect(transport.close).toHaveBeenCalled();
    await retry.submit();
    expect(assess).toHaveBeenCalledWith(
      "Ich möchte mich anmelden. Welche Unterlagen brauche ich?",
      4900,
    );
    expect(retry.state.phase).toBe("success");
  });
  it("waits for in-flight transcription after stopping and ignores duplicate events", async () => {
    const { retry, event, assess } = setup();
    await retry.start();
    event({
      type: "input_audio_buffer.speech_started",
      item_id: "a",
      audio_start_ms: 100,
    });
    retry.stop();
    expect(retry.state.phase).toBe("processing");
    event({
      type: "input_audio_buffer.speech_stopped",
      item_id: "a",
      audio_end_ms: 2500,
    });
    const final = {
      type: "conversation.item.input_audio_transcription.completed",
      item_id: "a",
      transcript: "Ich bin am dritten Mai eingezogen.",
    };
    event(final);
    event(final);
    await retry.submit();
    expect(assess).toHaveBeenCalledWith(final.transcript, 2400);
  });
  it("shows unsuccessful assessment and allows a fresh recording", async () => {
    const { retry, speech } = setup(false);
    await retry.start();
    speech("a", "Guten Tag.", 1300);
    retry.stop();
    await retry.submit();
    expect(retry.state.phase).toBe("retry");
    await retry.start();
    expect(retry.state.transcript).toBe("");
    await retry.close();
  });
  it("never submits silence or fabricates timing", async () => {
    const { retry, assess, event } = setup();
    await retry.start();
    event({
      type: "conversation.item.input_audio_transcription.completed",
      item_id: "a",
      transcript: "Hallo.",
    });
    retry.stop();
    await retry.submit();
    expect(retry.state.phase).toBe("error");
    expect(assess).not.toHaveBeenCalled();
  });
  it("retains the transcript after a request failure for resubmission", async () => {
    const { retry, speech, assess } = setup();
    assess.mockRejectedValueOnce(new Error("api_503"));
    await retry.start();
    speech("a", "Ich möchte mich anmelden.", 2200);
    retry.stop();
    await retry.submit();
    expect(retry.state.phase).toBe("ready");
    expect(retry.state.error).toBeInstanceOf(Error);
    await retry.submit();
    expect(retry.state.phase).toBe("success");
  });
  it("closes the microphone on backgrounding and discards late events", async () => {
    const { retry, transport, speech, assess } = setup();
    await retry.start();
    retry.interrupt();
    speech("late", "Nicht speichern.", 2000);
    expect(transport.close).toHaveBeenCalled();
    expect(retry.state.transcript).toBe("");
    expect(assess).not.toHaveBeenCalled();
  });
  it("does not connect when navigation cancels a pending transport import", async () => {
    let resolve!: (transport: {
      connect: () => Promise<void>;
      close: () => Promise<void>;
      setMicrophoneEnabled: () => void;
      interrupt: () => void;
    }) => void;
    const transport = {
      connect: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      setMicrophoneEnabled: vi.fn(),
      interrupt: vi.fn(),
    };
    const retry = new SpokenRetry(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
      vi.fn(),
      vi.fn(),
    );
    const starting = retry.start();
    await vi.waitFor(() => expect(resolve).toBeTypeOf("function"));
    await retry.close();
    resolve(transport);
    await starting;
    expect(transport.connect).not.toHaveBeenCalled();
    expect(transport.close).toHaveBeenCalled();
  });
});
