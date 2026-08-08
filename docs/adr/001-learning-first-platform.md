# ADR 001 — Build a Learning Orchestrator, not a general agent platform

## Status
Accepted for Phase 1.

## Context
The long-term product vision may include additional learning apps and eventually a Personal AI Assistant. Building a generic agent platform now would add complexity before product-market fit.

## Decision
Phase 1 uses a deterministic/controlled Learning Orchestrator with explicit session states, learner-memory types, and provider adapters.

## Consequences
- Higher control over pedagogy and evaluation.
- Easier debugging and cost management.
- Some abstractions may later be generalized, but only after a second concrete use case proves the need.
