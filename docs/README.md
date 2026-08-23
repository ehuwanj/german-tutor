# Architecture and product documentation

This directory contains the design authority for product behavior, learning architecture, data, operations, privacy, and delivery. Code-level READMEs explain implementation boundaries; these documents explain why those boundaries and rules exist.

## Reading paths

For any contributor, start with:

1. `00-product-spec.md`
2. `01-learning-architecture.md`
3. `03-learner-memory.md`
4. `07-platform-architecture.md`

Before changing learning logic, prompts, schemas, metering, compliance, or operations, also read documents 13–17 as required by the repository `AGENTS.md`.

## Organization

- Numbered documents define product and architecture decisions in a deliberate reading order.
- `adr/` records accepted architectural decisions and their trade-offs.
- `runbooks/` contains operational diagnosis and recovery procedures.
- Release-readiness documents capture milestone-specific verification evidence.

When behavior changes, update the relevant design document, contract, tests, and module README in the same change. Use `npm run validate:docs` to detect broken local Markdown links.
