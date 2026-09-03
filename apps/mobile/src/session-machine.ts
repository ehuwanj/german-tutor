export type VoiceState =
  | "ready"
  | "listening"
  | "processing"
  | "ai_speaking"
  | "reconnecting"
  | "error"
  | "paused";

export interface SessionUiState {
  voice: VoiceState;
  spokenTurns: number;
  typedTurns: number;
  /**
   * The active Scenario's `minMeaningfulSpokenTurns`. Held on the state rather
   * than hard-coded: the authored scenarios require 5, and a literal here would
   * enable "finish" a turn early and earn an `insufficient_spoken_turns` rejection
   * from the server.
   */
  minSpokenTurns: number;
  hintLevel: 0 | 1 | 2 | 3;
  captions: boolean;
  transcript: string[];
  canFinish: boolean;
}

export type SessionAction =
  | { type: "START_LISTENING" }
  | { type: "CANCEL_LISTENING" }
  | { type: "SUBMIT_SPEECH"; transcript: string }
  | { type: "RECEIVE_SPEECH"; transcript: string }
  | { type: "SUBMIT_TEXT"; transcript: string }
  | { type: "AI_RESPONDED"; transcript: string }
  | { type: "AI_FINISHED" }
  | { type: "NEXT_HINT" }
  | { type: "TOGGLE_CAPTIONS" }
  | { type: "PAUSE" }
  | { type: "RESUME" }
  | { type: "NETWORK_LOST" }
  | { type: "FAILED" }
  | { type: "RETRY" }
  /**
   * The server's classification result (docs/13 §2). It is authoritative and may
   * move the count in either direction — a noise-classified utterance the client
   * optimistically counted has to be given back.
   */
  | { type: "SERVER_TURN_COUNT"; meaningfulSpokenTurns: number }
  /** Starts a fresh session, adopting that Scenario's speaking minimum. */
  | { type: "RESET"; minSpokenTurns: number };

/** Fallback minimum used only until a Scenario supplies its own. */
const DEFAULT_MIN_SPOKEN_TURNS = 5;

export function createSessionState(
  options: { minSpokenTurns?: number } = {},
): SessionUiState {
  return {
    voice: "ready",
    spokenTurns: 0,
    typedTurns: 0,
    minSpokenTurns: options.minSpokenTurns ?? DEFAULT_MIN_SPOKEN_TURNS,
    hintLevel: 0,
    captions: true,
    transcript: [],
    canFinish: false,
  };
}

export const initialSessionState: SessionUiState = createSessionState();

export function sessionReducer(
  state: SessionUiState,
  action: SessionAction,
): SessionUiState {
  switch (action.type) {
    case "START_LISTENING":
      return { ...state, voice: "listening" };
    case "CANCEL_LISTENING":
    case "AI_FINISHED":
    case "RETRY":
      return { ...state, voice: "ready" };
    case "SUBMIT_SPEECH": {
      const spokenTurns = state.spokenTurns + 1;
      return {
        ...state,
        voice: "processing",
        spokenTurns,
        canFinish: spokenTurns >= state.minSpokenTurns,
        transcript: [...state.transcript, `Du: ${action.transcript}`],
      };
    }
    case "RECEIVE_SPEECH":
      return {
        ...state,
        voice: "processing",
        transcript: [...state.transcript, `Du: ${action.transcript}`],
      };
    case "RESET":
      return createSessionState({ minSpokenTurns: action.minSpokenTurns });
    case "SERVER_TURN_COUNT":
      return {
        ...state,
        spokenTurns: action.meaningfulSpokenTurns,
        canFinish: action.meaningfulSpokenTurns >= state.minSpokenTurns,
      };
    case "SUBMIT_TEXT":
      return {
        ...state,
        voice: "processing",
        typedTurns: state.typedTurns + 1,
        transcript: [
          ...state.transcript,
          `Text (zählt nicht): ${action.transcript}`,
        ],
      };
    case "AI_RESPONDED":
      return {
        ...state,
        voice: "ai_speaking",
        transcript: [...state.transcript, `AI: ${action.transcript}`],
      };
    case "NEXT_HINT":
      return {
        ...state,
        hintLevel: Math.min(3, state.hintLevel + 1) as 0 | 1 | 2 | 3,
      };
    case "TOGGLE_CAPTIONS":
      return { ...state, captions: !state.captions };
    case "PAUSE":
      return { ...state, voice: "paused" };
    case "RESUME":
      return { ...state, voice: "ready" };
    case "NETWORK_LOST":
      return { ...state, voice: "reconnecting" };
    case "FAILED":
      return { ...state, voice: "error" };
  }
}
