---
name: hehmde-pi-operations
description: Plan or troubleshoot Raspberry Pi and K3s operations, stateful upgrades, backup and recovery for Hehmde Lab.
---

# Raspberry Pi operations

Read Home Platform's AGENTS.md, docs/architecture.md and the runbook relevant to the operation, including docs/runbooks/raspberry-pi-bootstrap.md or backup-restore.md when applicable. For Gugum deployment read its helm/gugum/README.md and docs/platform-integration.md. Determine whether the task concerns local Kind or the Pi before choosing commands.

Account for the single-node Pi's shared failure domain, ARM64 images, local persistent storage, capacity, pinned component versions and recovery path. Confirm the actual target context without printing credentials. Use non-mutating diagnostics first when investigating and distinguish observed state from assumptions.

Before stateful or destructive changes follow the platform's verified-backup requirement and applicable restore runbook. Back up MySQL through database tools and MinIO via its supported API; never manipulate MinIO's data directory. Plan rollout checks and recovery or rollback for affected services. Run live changes only within the user's authorized task and report what was actually verified; do not treat a proposed backup as a verified backup.
