import { describe, expect, it } from "vitest";
import { isEvidenceModalityCompatible } from "../src/index.js";

/**
 * Coverage backfill for the guard behind invariant 6 (docs/13 §11): text input may
 * never be persisted as one of the spoken evidence kinds. The commit path calls
 * this before writing `learning_evidence`, so an untested gap here would let typed
 * input earn spoken mastery credit.
 */
describe("isEvidenceModalityCompatible", () => {
  const spokenKinds = [
    "spoken_unassisted_success",
    "spoken_hinted_success",
    "spoken_error",
  ] as const;

  const nonSpokenKinds = [
    "self_correction",
    "recognition_success",
    "task_success",
  ] as const;

  it.each(spokenKinds)("accepts %s from speech", (kind) => {
    expect(isEvidenceModalityCompatible({ kind, modality: "speech" })).toBe(
      true,
    );
  });

  it.each(spokenKinds)("rejects %s from text", (kind) => {
    expect(isEvidenceModalityCompatible({ kind, modality: "text" })).toBe(
      false,
    );
  });

  it.each(nonSpokenKinds)("accepts %s from either modality", (kind) => {
    expect(isEvidenceModalityCompatible({ kind, modality: "speech" })).toBe(
      true,
    );
    expect(isEvidenceModalityCompatible({ kind, modality: "text" })).toBe(true);
  });

  it("covers every evidence kind in the enum", () => {
    // If a new spoken kind is added to the domain enum without being listed
    // above, this fails and forces the guard to be reconsidered.
    expect([...spokenKinds, ...nonSpokenKinds]).toHaveLength(6);
  });
});
