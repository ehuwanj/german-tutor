/**
 * Public entry point for @ai-tutor/domain.
 *
 * The package's `exports` map points at `dist/index.js`, so every module that
 * should be importable from outside the package must be re-exported here.
 *
 * Contents are pure: no vendor SDKs, no I/O, no clock reads. Every rule function
 * takes its state and its notion of "now" as explicit arguments so the whole
 * learning engine is deterministic and testable (docs/13 §0 rule 5).
 */
export * from "./types.js";

export * from "./rules/config.js";
export * from "./rules/utterance.js";
export * from "./rules/mastery.js";
export * from "./rules/vocabulary.js";
export * from "./rules/error-patterns.js";
export * from "./rules/objectives.js";
export * from "./rules/session.js";
export * from "./rules/review.js";
export * from "./rules/recommendation.js";
export * from "./rules/mission.js";
export * from "./rules/feedback.js";
