# Curated learning content

This directory is the version-controlled source for authored teaching material and AI prompts. Content supplies a curated learning skeleton; models may generate constrained variations but may not invent objectives or learning policy.

## Layout

| Path | Purpose |
| --- | --- |
| `scenarios/` | Versioned real-world Scenario definitions, objectives, checks, roles, difficulty, and speaking requirements. |
| `skills/` | Canonical skill taxonomy referenced by scenarios and learner state. |
| `expressions/` | Canonical vocabulary/expression definitions and normalized keys. |
| `prompts/` | Versioned provider-neutral prompt text plus `prompt-lock.json` integrity metadata. |

## Authoring workflow

1. Add a new immutable version rather than editing published semantics in place.
2. Keep keys and versions consistent with filenames.
3. Reference only defined skill and expression keys.
4. Ensure every Scenario requires genuine learner speech, supports multiple turns, and leads to feedback and a spoken retry.
5. Run validation, pedagogical review, and native-German review before release.
6. Seed validated content into Postgres using an idempotent release workflow.

Validate from the repository root:

```powershell
npm run validate:content
npm run validate:prompts
```

After an intentional prompt edit, update the lock with `npm run lock:prompts`, review the diff, and run the evaluation gates. Prompt/model versions must remain observable so results can be reproduced.

The current authored seed catalog contains 40 Scenarios: five in each of the
eight launch domains in `docs/04-scenario-system.md` §8. Definitions remain
inactive unless included in the environment's
`CONTENT_ACTIVE_SCENARIOS` allowlist (or seeded explicitly with `--activate-all`).

The authoritative authoring and review rules are in [`docs/17-operations-and-content-workflow.md`](../docs/17-operations-and-content-workflow.md); Scenario structure is specified in [`docs/04-scenario-system.md`](../docs/04-scenario-system.md).
