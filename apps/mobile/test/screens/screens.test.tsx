import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act } from "react-test-renderer";
import { Alert } from "react-native";
import HomeScreen from "../../app/index";
import { FakeLearningClient, learningClient } from "../../src/learning-client";
import { scenarioBriefings } from "../../src/scenario-briefings";
import { mount } from "./harness";

vi.mock("../../src/learning-client", async (original) => {
  const actual = await original<typeof import("../../src/learning-client")>();
  return { ...actual, learningClient: new actual.FakeLearningClient() };
});

let app: Awaited<ReturnType<typeof mount>>;
beforeEach(async () => {
  vi.useFakeTimers();
  const fresh = new FakeLearningClient();
  for (const key of Object.getOwnPropertyNames(FakeLearningClient.prototype)) {
    if (key === "constructor") continue;
    const method = key as keyof FakeLearningClient;
    vi.spyOn(learningClient, method).mockImplementation(
      fresh[method].bind(fresh),
    );
  }
  app = await mount(HomeScreen);
});
afterEach(async () => {
  await app?.close();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function onboard() {
  await app.tapId("start-onboarding");
  await app.tap("Weiter zur Sprechprobe");
  await app.tapId("complete-baseline");
  app.title("Heute");
}
async function start() {
  await onboard();
  await app.tapId("open-mission");
  await prepareVocabulary();
  await app.tapId("start-session");
}
async function prepareVocabulary() {
  await app.tapId("prepare-vocabulary");
  app.title("Wörter & Sätze");
  for (let item = 0; item < 3; item++) {
    await app.tapId("vocabulary-reveal");
    await app.tapId("vocabulary-known");
  }
  await app.tapId("vocabulary-sentences");
  for (let item = 0; item < 3; item++) {
    await app.tapId("vocabulary-reveal");
    await app.tapId("vocabulary-known");
  }
  await app.tapId("vocabulary-complete");
  app.title("Vorbereitung");
}
async function speak() {
  await app.tapId("record-turn");
  app.visible("Ich höre zu");
  await app.tapId("record-turn");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(350);
  });
  await app.flush();
}
const scenario = scenarioBriefings["housing.viewing_apartment"]!;
async function feedback() {
  await start();
  for (
    let turn = 0;
    turn < scenario.completionConditions.minMeaningfulSpokenTurns;
    turn++
  )
    await speak();
  await app.tapId("finish-session");
  app.title("Dein Feedback");
}

describe("mobile screen workflows", () => {
  test("welcome → onboarding → baseline → Today persists the selected learning profile", async () => {
    app.title("Willkommen");
    await app.tapId("start-onboarding");
    expect(learningClient.signIn).toHaveBeenCalledOnce();
    app.title("Dein Lernziel");
    await app.tap("Arbeit");
    await app.tap("B2");
    await app.tapId("learner-language-en-US");
    await app.tap("Weiter zur Sprechprobe");
    expect(learningClient.onboard).toHaveBeenCalledWith({
      goal: "work",
      cefr: "B2",
      learnerLanguage: "en-US",
    });
    app.title("Sprechprobe");
    expect(learningClient.submitBaseline).not.toHaveBeenCalled();
    await app.tapId("complete-baseline");
    expect(learningClient.submitBaseline).toHaveBeenCalledWith(120);
    app.title("Heute");
    const mission = await learningClient.getMission();
    app.visible(mission.title);
    app.visible(mission.reason);
    await app.tapId("open-mission");
    app.title("Vorbereitung");
    app.visible(scenario.learnerRole);
    app.visible(scenario.tutorRole);
    expect(learningClient.createSession).not.toHaveBeenCalled();
  });

  test("practice selects its own scenario and briefing starts that scenario", async () => {
    await onboard();
    await app.tap("◉Üben");
    app.title("Üben");
    const card = app.tree.root.findAll(
      (node) =>
        typeof node.type === "string" &&
        node.props.onPress &&
        node.findAll((child) =>
          child.children.includes("Im Meeting nachfragen"),
        ).length > 0,
    )[0]!;
    await app.press(card);
    app.title("Vorbereitung");
    app.visible(scenarioBriefings["workplace.ask_clarification"]!.learnerRole);
    await prepareVocabulary();
    await app.tapId("start-session");
    expect(learningClient.createSession).toHaveBeenCalledWith(
      "workplace.ask_clarification",
    );
    app.title(scenarioBriefings["workplace.ask_clarification"]!.titleDe);
    await app.tapId("go-home");
    app.title("Heute");
  });

  test("practice handles an empty catalog and retries a failed catalog request", async () => {
    await onboard();
    vi.mocked(learningClient.getRecommendations).mockRejectedValueOnce(
      new Error("offline"),
    );
    await app.tap("◉Üben");
    app.visible("Übungen konnten nicht geladen werden.");
    vi.mocked(learningClient.getRecommendations).mockResolvedValueOnce([]);
    await app.tap("Noch einmal versuchen");
    app.visible("Noch keine Empfehlungen");
  });

  test("session gates completion on speech and preserves turns across pause and interruption", async () => {
    await start();
    expect(app.byId("finish-session").props.disabled).toBe(true);
    await app.tapId("next-hint");
    app.visible("Interesse · nächster Schritt");
    await app.tapId("toggle-captions");
    app.absent("Untertitel aus");
    await app.tapId("toggle-pause");
    app.visible("Pausiert");
    expect(app.byId("record-turn").props.disabled).toBe(true);
    await app.tapId("toggle-pause");
    expect(learningClient.submitSpeech).not.toHaveBeenCalled();
    await speak();
    await app.tapId("simulate-network-loss");
    app.visible("Verbindung wird wiederhergestellt");
    expect(app.byId("record-turn").props.disabled).toBe(true);
    await app.tapId("recover-session");
    app.visible("1 gesprochene Beiträge");
    for (
      let turn = 1;
      turn < scenario.completionConditions.minMeaningfulSpokenTurns;
      turn++
    ) {
      expect(app.byId("finish-session").props.disabled).toBe(true);
      await speak();
    }
    expect(learningClient.submitSpeech).toHaveBeenCalledTimes(
      scenario.completionConditions.minMeaningfulSpokenTurns,
    );
    expect(app.byId("finish-session").props.disabled).toBe(false);
    await app.tapId("finish-session");
    expect(learningClient.completeRoleplay).toHaveBeenCalledWith("session-1");
    app.title("Dein Feedback");
  });

  test("feedback → targeted retry → review → progress verifies outcomes and distinct review modalities", async () => {
    await feedback();
    const result = await learningClient.getFeedback("session-1");
    app.visible(result.strength);
    app.visible(result.items[0]!.originalDe);
    app.visible(result.items[0]!.correctedDe);
    for (const [label, rating] of [
      ["Hilfreich", "helpful"],
      ["Nicht hilfreich", "not_helpful"],
      ["Kein Fehler", "not_an_error"],
    ]) {
      await app.tap(label!);
      expect(learningClient.rateFeedback).toHaveBeenLastCalledWith(
        result.items[0]!.id,
        rating,
      );
    }
    await app.tapId("start-retry");
    app.title("Noch einmal anwenden");
    app.visible(result.retryPrompt);
    vi.mocked(learningClient.submitRetry).mockResolvedValueOnce(false);
    await app.tapId("submit-retry");
    app.title("Noch einmal anwenden");
    expect(Alert.alert).not.toHaveBeenCalled();
    await app.tapId("submit-retry");
    expect(learningClient.submitRetry).toHaveBeenLastCalledWith(
      "session-1",
      expect.stringContaining("interessiere mich"),
      3000,
    );
    expect(Alert.alert).toHaveBeenCalledWith(
      "Gut angewendet",
      expect.any(String),
      expect.any(Array),
    );
    await act(async () => {
      vi.mocked(Alert.alert).mock.calls.at(-1)![2]![0]!.onPress!();
    });
    await app.flush();
    app.title("Review");
    const review = (await learningClient.getReviews())[0]!;
    app.visible(review.prompt);
    await app.tap("Barrierefreie Texteingabe (keine Sprech-Evidenz)");
    expect(learningClient.submitReview).toHaveBeenLastCalledWith(
      review.id,
      "unassisted_success",
      "text",
    );
    vi.mocked(learningClient.getReviews).mockResolvedValue([]);
    await app.tap("Antwort sprechen");
    expect(learningClient.submitReview).toHaveBeenLastCalledWith(
      review.id,
      "unassisted_success",
      "speech",
    );
    app.visible("Heute ist nichts fällig.");
    await app.tap("↗Fortschritt");
    app.title("Fortschritt");
    app.visible("Rückfragen im Gespräch");
    app.visible("Dativ nach Präpositionen");
    app.visible("+1 neu gesprochen");
    app.visible("positive Tendenz");
  });

  test("empty review and progress avoid unsupported improvement claims", async () => {
    await onboard();
    await app.tap("↻Review");
    app.visible("Heute ist nichts fällig.");
    await app.tap("↗Fortschritt");
    app.visible("Noch nicht genug Evidenz für einen Trend.");
    app.visible("noch unsicher");
    app.absent("positive Tendenz");
  });

  test("settings saves edits, repeats baseline, and returns home", async () => {
    await onboard();
    await app.tapId("open-settings");
    app.title("Einstellungen");
    app.visible("demo@example.test");
    await app.tap("Sicherheit");
    await app.tap("A2");
    await app.tap("Französisch");
    await app.tap("Änderungen speichern");
    expect(learningClient.onboard).toHaveBeenLastCalledWith({
      goal: "confidence",
      cefr: "A2",
      learnerLanguage: "fr-FR",
    });
    app.visible("Gespeichert");
    await app.tap("Sprechprobe erneut machen");
    app.title("Sprechprobe");
    app.absent("SCHRITT 2 VON 2");
    await app.tapId("complete-baseline");
    app.title("Einstellungen");
    await app.tapId("go-home");
    app.title("Heute");
  });
});
