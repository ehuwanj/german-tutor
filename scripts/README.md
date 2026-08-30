# Repository scripts

This directory contains small automation programs used by root-level npm commands and CI. Scripts validate repository artifacts or orchestrate disposable local services; they are not production runtime code.

| Script | Root command / purpose |
| --- | --- |
| `validate-doc-links.mjs` | `npm run validate:docs`; checks local documentation links. |
| `validate-content.mjs` | `npm run validate:content`; checks authored content, filenames, references, and invariants. |
| `validate-prompts.mjs` | `npm run validate:prompts` / `npm run lock:prompts`; verifies or updates prompt integrity metadata. |
| `run-fast-eval.mjs` | `npm run eval:fast`; runs the fast golden evaluation suite. |
| `test-db.mjs` | Starts/stops the disposable database used by adapter suites. |
| `assert-db-tests-ran.mjs` | Fails CI when required database suites were skipped. |
| `test-storage.mjs` | Exercises local private-storage policies and behavior. |
| `seed-content.mjs` | Idempotently seeds validated skills, expressions, and immutable Scenario versions into PostgreSQL. |
| `seed-content-rest.mjs` | Performs the same release-time content seed through the Supabase Data API with an administrative key. |

Scripts should be deterministic, non-interactive in CI, fail with a non-zero exit code, and print actionable errors. Keep credentials in environment variables, never command output or generated files. Use cross-platform Node APIs when practical because contributors commonly run PowerShell on Windows.
