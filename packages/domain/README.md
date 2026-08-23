# Domain

`@ai-tutor/domain` is the pure learning engine. It defines learning-state types and deterministic rules for evidence, mastery, vocabulary, recurring errors, objectives, sessions, review spacing, recommendations, Daily Missions, utterance classification, and feedback selection.

## Design constraints

- No network, database, filesystem, clock, UI, or vendor-SDK access.
- All state and the current time are explicit inputs.
- Learning constants come from the versioned rules configuration in `src/rules/config.ts`; literals that bypass it are defects.
- One error occurrence is evidence, not automatically a persistent error pattern.
- Typed and spoken evidence remain distinct; only server-classified meaningful speech counts toward speaking completion and metering.
- Derived learner-state changes must remain replayable, idempotent, and attributable to evidence.

## Layout

`src/types.ts` contains shared domain types. Each file under `src/rules/` owns one cohesive policy area. `src/index.ts` is the public package surface; export new public rules there.

The typical flow is:

```text
raw session evidence
  -> classify utterances and objective checks
  -> determine deterministic session transition
  -> update mastery/vocabulary/error hypotheses
  -> schedule review
  -> rank future recommendations and mission
```

Every rule change should include focused unit tests and, where relevant, replay/invariant tests. Before changing this package, read `docs/13-learning-rules.md` and the related learning-architecture documents.

Run `npm run test --workspace=@ai-tutor/domain` and `npm run typecheck --workspace=@ai-tutor/domain`.
