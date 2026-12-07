---
name: hehmde-task-context
description: Orient any Hehmde Lab agent before nontrivial work in Gugum or Home Platform, including cross-repository changes.
---

# Establish task context

Identify the requested outcome, affected repository and relevant existing changes. Read that repository's AGENTS.md and the documents it identifies for the task; inspect the relevant implementation and accepted behavior before deciding what to change. Distinguish existing behavior, deferred backlog items, and assumptions.

For work spanning both repositories, consult Gugum's docs/platform-integration.md and Home Platform's docs/architecture.md. Trace the actual manifests and code if documentation disagrees. Preserve the platform/application ownership and security boundaries, and flag contract changes that require coordination.

Determine practical acceptance criteria and checks appropriate to the request. Ask only for missing decisions that block progress; record unresolved assumptions and constraints in the handoff.
