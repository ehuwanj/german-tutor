import { vi } from "vitest";

// Keep React, queries, screen handlers and reducers real. Only native host
// components are replaced: no device, microphone or network is used here.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.stubEnv("EXPO_PUBLIC_USE_HTTP_API", "false");
vi.stubEnv("EXPO_PUBLIC_E2E", "true");
vi.mock("react-native", () => ({
  ActivityIndicator: "ActivityIndicator",
  View: "View",
  Text: "Text",
  TextInput: "TextInput",
  Pressable: "Pressable",
  ScrollView: "ScrollView",
  KeyboardAvoidingView: "KeyboardAvoidingView",
  Button: "Button",
  StyleSheet: { create: (styles: unknown) => styles },
  Platform: { OS: "android" },
  Keyboard: { dismiss: vi.fn() },
  Alert: { alert: vi.fn() },
  AppState: { addEventListener: vi.fn(() => ({ remove: vi.fn() })) },
  BackHandler: { addEventListener: vi.fn(() => ({ remove: vi.fn() })) },
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: "SafeAreaView",
}));
// Native voice widgets have separate controller tests and device coverage.
vi.mock("../../src/voice-sample", () => ({ VoiceSample: "VoiceSample" }));
vi.mock("../../src/spoken-retry-view", () => ({
  SpokenRetryView: "SpokenRetryView",
}));
