import {
  mediaDevices,
  MediaStream,
  RTCPeerConnection,
  RTCSessionDescription,
  type MediaStreamTrack,
} from "react-native-webrtc";

export type RealtimeTransportState =
  "idle" | "connecting" | "connected" | "reconnecting" | "closed" | "error";

export interface RealtimeTransportCallbacks {
  onState(state: RealtimeTransportState): void;
  onEvent(event: Record<string, unknown>): void;
  onError(error: Error): void;
}

export interface RealtimeInitializer {
  (sdpOffer: string): Promise<{ callId: string; sdpAnswer: string }>;
}

/**
 * Native WebRTC transport. It owns media and provider data-channel lifecycle but
 * knows nothing about learning state or OpenAI credentials.
 */
export class RealtimeTransport {
  private peer: RTCPeerConnection | undefined;
  private channel:
    ReturnType<RTCPeerConnection["createDataChannel"]> | undefined;
  private localStream: MediaStream | undefined;
  private callId: string | undefined;
  private durationTimer: ReturnType<typeof setTimeout> | undefined;
  private closedByUser = false;
  private generation = 0;

  constructor(
    private readonly initialize: RealtimeInitializer,
    private readonly callbacks: RealtimeTransportCallbacks,
    private readonly targetDurationMs = 10 * 60 * 1000,
  ) {}

  async connect(): Promise<void> {
    const generation = ++this.generation;
    const ensureActive = () => {
      if (generation !== this.generation)
        throw new Error("voice_connection_cancelled");
    };
    this.closedByUser = false;
    this.callbacks.onState("connecting");
    try {
      const stream = await mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
      if (generation !== this.generation) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      this.localStream = stream;
      const peer = new RTCPeerConnection();
      this.peer = peer;
      for (const track of stream.getAudioTracks()) peer.addTrack(track, stream);
      const channel = peer.createDataChannel("oai-events");
      this.channel = channel;
      channel.onmessage = (message: { data: string }) =>
        this.receive(message.data);
      channel.onerror = () =>
        this.fail(new Error("Realtime data channel failed."));
      const connected = new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error("voice_connection_timeout")),
          30_000,
        );
        channel.onopen = () => {
          clearTimeout(timeout);
          this.callbacks.onState("connected");
          resolve();
        };
        channel.onclose = () => {
          clearTimeout(timeout);
          reject(new Error("voice_connection_closed"));
        };
      });
      // Negotiation can fail before we await the data channel.
      void connected.catch(() => undefined);
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "failed" && !this.closedByUser)
          this.callbacks.onState("reconnecting");
        if (peer.connectionState === "closed") this.callbacks.onState("closed");
      };
      const offer = await peer.createOffer({ offerToReceiveAudio: true });
      ensureActive();
      await peer.setLocalDescription(offer);
      ensureActive();
      await waitForIceGathering(peer);
      ensureActive();
      const sdpOffer = peer.localDescription?.sdp;
      if (!sdpOffer) throw new Error("WebRTC did not create an SDP offer.");
      const answer = await this.initialize(sdpOffer);
      ensureActive();
      await peer.setRemoteDescription(
        new RTCSessionDescription({ type: "answer", sdp: answer.sdpAnswer }),
      );
      this.peer = peer;
      this.channel = channel;
      this.localStream = stream;
      this.callId = answer.callId;
      await connected;
      ensureActive();
      this.durationTimer = setTimeout(
        () => void this.close(),
        this.targetDurationMs,
      );
    } catch (error) {
      if (generation !== this.generation) return;
      await this.close();
      this.fail(
        error instanceof Error
          ? error
          : new Error("Realtime connection failed."),
      );
      throw error;
    }
  }

  /** Client-side barge-in: stop queued audio and cancel the active response. */
  interrupt(): void {
    this.send({ type: "response.cancel" });
    this.send({ type: "output_audio_buffer.clear" });
  }

  setMicrophoneEnabled(enabled: boolean): void {
    for (const track of this.localStream?.getAudioTracks() ?? [])
      track.enabled = enabled;
  }

  async reconnect(): Promise<void> {
    this.callbacks.onState("reconnecting");
    await this.close();
    await this.connect();
  }

  async close(): Promise<void> {
    this.generation++;
    this.closedByUser = true;
    this.channel?.close();
    this.peer?.close();
    this.stopMedia();
    this.channel = undefined;
    this.peer = undefined;
    this.callId = undefined;
    if (this.durationTimer) clearTimeout(this.durationTimer);
    this.durationTimer = undefined;
    this.callbacks.onState("closed");
  }

  get activeCallId(): string | undefined {
    return this.callId;
  }

  private send(event: Record<string, unknown>): void {
    if (this.channel?.readyState !== "open") return;
    this.channel.send(JSON.stringify(event));
  }

  private receive(raw: string): void {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed)) {
        if (parsed.type === "error")
          this.fail(new Error("voice_provider_error"));
        else this.callbacks.onEvent(parsed);
      }
    } catch {
      this.fail(new Error("Realtime returned an invalid data event."));
    }
  }

  private stopMedia(): void {
    for (const track of this.localStream?.getTracks() ?? [])
      (track as MediaStreamTrack).stop();
    this.localStream = undefined;
  }

  private fail(error: Error): void {
    void this.close();
    this.callbacks.onState("error");
    this.callbacks.onError(error);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function waitForIceGathering(peer: RTCPeerConnection): Promise<void> {
  if (peer.iceGatheringState === "complete") return;
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("WebRTC ICE gathering timed out.")),
      10_000,
    );
    peer.onicegatheringstatechange = () => {
      if (peer.iceGatheringState !== "complete") return;
      clearTimeout(timeout);
      peer.onicegatheringstatechange = null;
      resolve();
    };
  });
}
