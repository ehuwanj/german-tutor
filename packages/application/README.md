# Application layer

`@ai-tutor/application` contains the Learning Orchestrator's use cases and the ports implemented by infrastructure adapters. It coordinates work; pure learning policy remains in `@ai-tutor/domain`, and HTTP concerns remain in `apps/api`.

## Responsibilities

- Define repository, AI-provider, clock, task, and transaction-facing ports.
- Run the post-session analysis pipeline through validated structured outputs.
- Map analysis into one atomic, auditable learning commit.
- Enforce pedagogical closure: focused feedback must lead to retry/reuse.
- Coordinate retry assessment, feedback ratings, and in-process task behavior.

## Layout and workflow

| File | Purpose |
| --- | --- |
| `ports.ts` | Vendor-neutral interfaces and shared use-case inputs. |
| `analysis-pipeline.ts` | Calls analysis stages and validates their results. |
| `analysis-closure.ts` | Ensures feedback/retry output closes the learning loop. |
| `analysis-commit-mapping.ts` | Converts analysis results to persistent evidence and derived updates. |
| `retry-and-rating.ts` | Retry assessment and learner feedback handling. |
| `in-process-tasks.ts` | Deterministic local task implementation. |
| `fakes.ts`, `testing/` | Test adapters and provider contract suite. |

```text
completed roleplay
  -> structured analysis
  -> validate and quarantine invalid output
  -> select focused feedback and retry
  -> map evidence/provenance
  -> atomic learning commit
  -> future review and recommendation inputs
```

New vendor behavior should enter through a port. New learning formulas should be implemented and tested in `domain`, then orchestrated here.

Run `npm run test --workspace=@ai-tutor/application` and `npm run typecheck --workspace=@ai-tutor/application` from the repository root.
