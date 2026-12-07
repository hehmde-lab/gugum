---
name: hehmde-kubernetes-helm
description: Change or diagnose Kubernetes and Helm configuration for Gugum and Home Platform, including their shared routing, credentials, and storage contracts.
---

# Kubernetes and Helm for Hehmde Lab

Read both repositories' AGENTS.md, Home Platform's docs/architecture.md, and Gugum's docs/platform-integration.md; use the relevant deployment guide or runbook for the task. Inspect actual charts and values, and treat conflicting documentation as a finding. Home Platform owns K3s, shared services, ingress and onboarding; Gugum owns its workload chart and application behavior. The integration document describes the current onboarding contract.

For chart changes check namespaces, Secret and ConfigMap references, service endpoints, resource requests, probes, network policies, ARM64 images and persistent volume ownership as applicable. Retain stateful volumes, avoid platform administrator credentials in workloads, and keep actual secrets out of Helm values and output. Keep MinIO private; never modify its underlying data files.

Preserve the shared host routing: `/gugum`, `/gugum/api`, and `/media`. For signed media, remove only the intended `/media` prefix and preserve host, query, method and body. Coordinate and document changes to either side of the contract.

Use `helm lint` and `helm template` on each affected chart with relevant non-secret values when available; inspect rendered resources without exposing secrets. Validate any changed Kind override as well. Report actual commands and limitations; rendering alone does not establish cluster behavior. For live rollout use the existing deployment runbook and the task's authorization, with an appropriate recovery path.

References: https://helm.sh/docs/chart_template_guide/debugging/ and https://kubernetes.io/docs/concepts/configuration/overview/.
