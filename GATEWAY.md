# Gugum gateway configuration

`platform-values.yaml` contains both application and shared-gateway values. Apply
it directly to the application chart. Extract only its `gateway` mapping when
supplying values to the platform chart; passing the entire file there would also
override unrelated platform settings. For example, with Python and PyYAML:

```powershell
python -c "import sys,yaml; yaml.safe_dump(yaml.safe_load(open('platform-values.yaml', encoding='utf-8'))['gateway'], sys.stdout, sort_keys=False)" | helm template home-platform C:/prog/home-platform/helm/home-platform -n platform -f -
```

For an upgrade, use the same extracted mapping with the operator's reviewed
platform values and explicit release settings. This example only renders and
does not enable the gateway or apply anything.
Set the exact HTTPS origin in the embedded Authentik blueprint and replace the
example domains in the Authelia rules when using Authelia. The shared platform
currently accepts one application declaration at a time. The embedded blueprint
contains no credentials; verify import and ensure only authorized users belong
to the application group before enabling routes.

The blueprint intentionally does not manage the embedded outpost. A platform
administrator must add `gugum-forward-auth` to the outpost's providers while
preserving every existing provider. Multiple application blueprints must never
replace the shared provider list independently. Verify blueprint import, the
outpost assignment, group membership, MFA, allowed and denied sign-ins, and
forged identity headers before routing users to the application.

For an existing installation, back up Authentik and its recovery material,
record the existing provider and outpost assignments, and rehearse the entire
change in an isolated environment. Removing a platform-managed blueprint or
changing its ownership may affect existing Authentik objects; Helm rendering
alone does not establish whether those objects survive or whether the imported
application blueprint reconciles successfully. Do not upgrade the live release
until the object lifecycle, route and policy transition, rollback, and recovery
have been tested. Check the complete installed NetworkPolicy set and actual CNI
enforcement; policy manifests alone do not prove isolation.

When switching from the external blueprint ConfigMap to the inline blueprint,
explicitly clear `identity.authentik.applicationBlueprintConfigMap` in the
platform release, including when using `--reuse-values`. The chart rejects both
options together. Retain the old ConfigMap and a tested rollback path until the
new import and application access have been verified.
