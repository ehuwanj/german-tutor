import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { VocabularyCards, vocabularyMeaning } from "./vocabulary-practice";
import type { ScenarioVocabulary } from "./vocabulary-types";

vi.mock("react-native", () => ({
  ActivityIndicator: "ActivityIndicator",
  Pressable: "Pressable",
  Text: "Text",
  View: "View",
  StyleSheet: { create: (styles: unknown) => styles },
}));

const catalog: ScenarioVocabulary = {
  scenarioKey: "housing.viewing_apartment",
  scenarioVersion: 2,
  items: [
    {
      id: "1",
      key: "word",
      lemma: "die Kaution",
      itemType: "word",
      cefrLevel: "B1",
      localizedGlosses: { "en-US": "deposit", "zh-CN": "押金" },
    },
    {
      id: "2",
      key: "sentence",
      lemma: "Wie hoch ist die Warmmiete?",
      itemType: "expression",
      cefrLevel: "B1",
      localizedGlosses: {
        "en-US": "How much is the warm rent?",
        "zh-CN": "暖租是多少？",
      },
    },
  ],
};

describe("vocabulary preparation", () => {
  it("uses the learner language, then an explicit English fallback", () => {
    expect(vocabularyMeaning(catalog.items[0]!, "zh-CN").text).toBe("押金");
    expect(vocabularyMeaning(catalog.items[0]!, "fr-FR")).toEqual({
      text: "deposit",
      label: "Bedeutung (Englisch)",
    });
    expect(
      vocabularyMeaning(
        { ...catalog.items[0]!, localizedGlosses: {} },
        "fr-FR",
      ),
    ).toEqual({
      text: "die Kaution",
      label: "Deutsch – keine Übersetzung verfügbar",
    });
  });

  it("requires self-checking words before sentences and completion", async () => {
    const complete = vi.fn();
    let tree: ReturnType<typeof create>;
    await act(async () => {
      tree = create(
        createElement(VocabularyCards, {
          catalog,
          language: "zh-CN",
          onComplete: complete,
        }),
      );
    });
    const button = (id: string) => tree.root.findByProps({ testID: id });
    await act(async () => button("vocabulary-reveal").props.onPress());
    await act(async () => button("vocabulary-repeat").props.onPress());
    expect(button("vocabulary-reveal")).toBeDefined();
    await act(async () => button("vocabulary-reveal").props.onPress());
    await act(async () => button("vocabulary-known").props.onPress());
    await act(async () => button("vocabulary-sentences").props.onPress());
    await act(async () => button("vocabulary-reveal").props.onPress());
    await act(async () => button("vocabulary-known").props.onPress());
    expect(complete).not.toHaveBeenCalled();
    await act(async () => button("vocabulary-complete").props.onPress());
    expect(complete).toHaveBeenCalledOnce();
  });
});
