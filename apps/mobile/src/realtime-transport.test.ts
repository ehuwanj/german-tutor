import { afterEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({
  track: { enabled: true, stop: vi.fn() },
  close: vi.fn(),
}));
vi.mock("react-native-webrtc", () => ({
  mediaDevices: {
    getUserMedia: async () => ({
      getAudioTracks: () => [native.track],
      getTracks: () => [native.track],
    }),
  },
  RTCPeerConnection: class {
    iceGatheringState = "complete";
    localDescription = { sdp: "test-offer" };
    channel = {
      onopen: () => {},
      onclose: () => {},
      close() {
        this.onclose();
      },
    };
    addTrack() {}
    createDataChannel() {
      return this.channel;
    }
    async createOffer() {
      return this.localDescription;
    }
    async setLocalDescription() {}
    async setRemoteDescription() {
      this.channel.onopen();
    }
    close() {
      native.close();
    }
  },
  RTCSessionDescription: class {},
}));
import { RealtimeTransport } from "./realtime-transport";
afterEach(() => vi.clearAllMocks());
describe("native microphone lifecycle", () => {
  it("does not reopen the microphone when navigation cancels a cloud handshake", async () => {
    let resolve!: (value: { callId: string; sdpAnswer: string }) => void;
    const initialize = vi.fn(
      () =>
        new Promise<{ callId: string; sdpAnswer: string }>((done) => {
          resolve = done;
        }),
    );
    const callbacks = { onState: vi.fn(), onEvent: vi.fn(), onError: vi.fn() };
    const transport = new RealtimeTransport(initialize, callbacks);
    const connecting = transport.connect();
    await vi.waitFor(() => expect(initialize).toHaveBeenCalled());
    await transport.close();
    resolve({ callId: "cancelled", sdpAnswer: "answer" });
    await connecting;
    expect(native.track.stop).toHaveBeenCalled();
    expect(callbacks.onState).not.toHaveBeenCalledWith("connected");
    expect(callbacks.onError).not.toHaveBeenCalled();
  });
  it("releases captured media when the cloud handshake fails", async () => {
    const callbacks = { onState: vi.fn(), onEvent: vi.fn(), onError: vi.fn() };
    const transport = new RealtimeTransport(async () => {
      throw new Error("api_500");
    }, callbacks);
    await expect(transport.connect()).rejects.toThrow("api_500");
    expect(native.track.stop).toHaveBeenCalled();
    expect(native.close).toHaveBeenCalled();
    expect(callbacks.onState).toHaveBeenLastCalledWith("error");
  });
  it("controls the real track and releases it after a successful connection", async () => {
    const callbacks = { onState: vi.fn(), onEvent: vi.fn(), onError: vi.fn() };
    const transport = new RealtimeTransport(
      async () => ({ callId: "test", sdpAnswer: "answer" }),
      callbacks,
    );
    await transport.connect();
    expect(callbacks.onState).toHaveBeenCalledWith("connected");
    transport.setMicrophoneEnabled(false);
    expect(native.track.enabled).toBe(false);
    transport.setMicrophoneEnabled(true);
    expect(native.track.enabled).toBe(true);
    await transport.close();
    expect(native.track.stop).toHaveBeenCalled();
  });
});
