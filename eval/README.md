# Evaluation datasets

This directory contains version-controlled quality cases for AI and deterministic learning behavior. Evaluations protect the learner from false corrections, schema failures, privacy leakage, poor feedback discipline, and regressions when prompts or models change.

## Current layout

`utterances/fast-golden.json` is the fast deterministic suite used on normal development and pull-request paths. The architecture allows future session, synthetic-profile, and recorded-baseline datasets as described in `docs/17-operations-and-content-workflow.md`.

Run the fast gate from the repository root:

```powershell
npm run eval:fast
```

Cases should use synthetic learning context, not real learner transcripts or personal data. Each case needs a stable ID, explicit expected behavior, and tags useful for diagnosing regressions. When an accepted behavior changes, review both the dataset and its baseline; never weaken a gate merely to make a new prompt pass.
