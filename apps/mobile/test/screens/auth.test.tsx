import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act } from "react-test-renderer";
import HomeScreen from "../../app/index";
import { learningClient } from "../../src/learning-client";
import { mount } from "./harness";

vi.hoisted(() => {
  process.env.EXPO_PUBLIC_USE_HTTP_API = "true";
});
vi.mock("../../src/learning-client", async (original) => {
  const actual = await original<typeof import("../../src/learning-client")>();
  const client = new actual.FakeLearningClient();
  return {
    ...actual,
    learningClient: {
      restoreSession: vi.fn(),
      checkpoint: vi.fn(),
      signOut: vi.fn(),
      signIn: vi.fn(),
      signUp: vi.fn(),
      getSettings: vi.fn(),
      onboard: vi.fn(),
      submitBaseline: vi.fn(),
      getMission: vi.fn(() => client.getMission()),
      getRecommendations: vi.fn(() => client.getRecommendations()),
      getAccountProfile: vi.fn(),
      getActiveSession: vi.fn(),
      getFeedback: vi.fn(() => client.getFeedback("saved-session")),
    },
  };
});

let app: Awaited<ReturnType<typeof mount>>;
const settings = {
  goal: "work",
  cefr: "B2",
  learnerLanguage: "en-US",
  hasBaseline: true,
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(learningClient.restoreSession!).mockResolvedValue(null);
  vi.mocked(learningClient.getSettings!).mockResolvedValue(null);
  vi.mocked(learningClient.getActiveSession!).mockResolvedValue(null);
  vi.mocked(learningClient.getAccountProfile).mockResolvedValue({
    email: "learner@example.test",
    firstName: "Alex",
  });
});
afterEach(async () => {
  await app?.close();
  vi.clearAllMocks();
  vi.useRealTimers();
});
async function login() {
  app = await mount(HomeScreen);
  await app.tapId("start-onboarding");
  app.title("Anmelden");
  await app.change("auth-email", "learner@example.test");
  await app.change("auth-password", "test-password");
}

test("auth validates input, recovers from rejected credentials, and signs in", async () => {
  app = await mount(HomeScreen);
  await app.tapId("start-onboarding");
  expect(app.byId("auth-sign-in").props.disabled).toBe(true);
  expect(app.byId("auth-sign-up").props.disabled).toBe(true);
  await app.change("auth-email", "invalid");
  await app.change("auth-password", "long-password");
  expect(app.byId("auth-sign-in").props.disabled).toBe(true);
  await app.change("auth-email", "learner@example.test");
  vi.mocked(learningClient.signIn).mockRejectedValueOnce(
    new Error("invalid_credentials"),
  );
  await app.tapId("auth-sign-in");
  app.title("Anmelden");
  expect(
    app.tree.root.findAll(
      (node) =>
        typeof node.type === "string" &&
        node.props.accessibilityRole === "alert",
    ),
  ).toHaveLength(1);
  await app.tapId("auth-change-email");
  expect(app.byId("auth-email").props.value).toBe("");
  await app.change("auth-email", " learner@example.test ");
  await app.tapId("auth-sign-in");
  expect(learningClient.signIn).toHaveBeenLastCalledWith({
    email: "learner@example.test",
    password: "long-password",
  });
  app.title("Dein Lernziel");
});

test("new account proceeds through onboarding and native baseline continuation checkpoints", async () => {
  await login();
  await app.tapId("auth-sign-up");
  expect(learningClient.signUp).toHaveBeenCalledWith({
    email: "learner@example.test",
    password: "test-password",
  });
  app.title("Dein Lernziel");
  await app.tap("Weiter zur Sprechprobe");
  expect(learningClient.checkpoint).toHaveBeenLastCalledWith("baseline");
  app.title("Sprechprobe");
  // The native recorder is tested separately; verify the parent callback does
  // not turn a local microphone check into server-verified speech seconds.
  const sample = app.tree.root.find(
    (node) => String(node.type) === "VoiceSample",
  );
  await act(async () => {
    await sample.props.onContinue();
  });
  await app.flush();
  expect(learningClient.submitBaseline).toHaveBeenCalledWith(0);
  expect(learningClient.checkpoint).toHaveBeenLastCalledWith("today");
  app.title("Heute");
});

test.each([false, true])(
  "returning login routes according to hasBaseline=%s",
  async (hasBaseline) => {
    vi.mocked(learningClient.getSettings!).mockResolvedValue({
      ...settings,
      hasBaseline,
    });
    await login();
    await app.tapId("auth-sign-in");
    app.title(hasBaseline ? "Heute" : "Sprechprobe");
    expect(learningClient.checkpoint).toHaveBeenCalledWith(
      hasBaseline ? "today" : "baseline",
    );
  },
);

test("profile load failure stays on auth and allows another attempt", async () => {
  await login();
  vi.mocked(learningClient.getSettings!).mockRejectedValueOnce(
    new Error("offline"),
  );
  await app.tapId("auth-sign-in");
  app.title("Anmelden");
  app.visible("Dein Lernprofil konnte gerade nicht geladen werden.");
  await app.change("auth-password", "test-password");
  await app.tapId("auth-sign-in");
  app.title("Dein Lernziel");
});

test("startup restoration retries a network failure and opens the saved route", async () => {
  vi.mocked(learningClient.restoreSession!)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue("today");
  app = await mount(HomeScreen);
  app.visible("Deine Anmeldung konnte gerade nicht wiederhergestellt werden.");
  await app.tap("Erneut versuchen");
  expect(learningClient.restoreSession).toHaveBeenCalledTimes(2);
  app.title("Heute");
  app.visible("Hallo Alex");
});

test("settings loads the saved profile, recovers account lookup, and signs out", async () => {
  vi.mocked(learningClient.restoreSession!).mockResolvedValue("today");
  vi.mocked(learningClient.getSettings!).mockResolvedValue(settings);
  vi.mocked(learningClient.getAccountProfile).mockRejectedValue(
    new Error("offline"),
  );
  app = await mount(HomeScreen);
  await app.tapId("open-settings");
  app.visible("Deine E-Mail-Adresse konnte nicht geladen werden.");
  vi.mocked(learningClient.getAccountProfile).mockResolvedValue({
    email: "learner@example.test",
    firstName: null,
  });
  await app.tap("Konto erneut laden");
  app.visible("learner@example.test");
  await app.tap("Änderungen speichern");
  expect(learningClient.onboard).toHaveBeenCalledWith({
    goal: "work",
    cefr: "B2",
    learnerLanguage: "en-US",
  });
  await app.tapId("auth-sign-out");
  expect(learningClient.signOut).toHaveBeenCalledOnce();
  app.title("Anmelden");
  expect(app.byId("auth-email").props.value).toBe("");
  expect(app.byId("auth-password").props.value).toBe("");
  expect(app.queries.getQueryData(["account-profile"])).toBeUndefined();
});

test("Today resumes pending retry with the saved feedback and session", async () => {
  vi.mocked(learningClient.restoreSession!).mockResolvedValue("today");
  vi.mocked(learningClient.getActiveSession!).mockResolvedValue({
    id: "saved-session",
    scenarioKey: "housing.viewing_apartment",
    state: "retry_active",
    meaningfulSpokenTurns: 5,
  });
  app = await mount(HomeScreen);
  app.visible("Offene Wiederholung");
  await app.tapId("resume-session");
  expect(learningClient.getFeedback).toHaveBeenCalledWith("saved-session");
  app.title("Noch einmal anwenden");
  const retry = app.tree.root.find(
    (node) => String(node.type) === "SpokenRetryView",
  );
  expect(retry.props.sessionId).toBe("saved-session");
  expect(retry.props.scenarioKey).toBe("housing.viewing_apartment");
});
