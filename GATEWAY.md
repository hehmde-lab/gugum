# Gugum gateway configuration

`platform-values.yaml` contains application settings and gateway route references.
Generate a narrowly scoped platform values file using the Home Platform transformer;
it reads the application components and runtime media contract without passing unrelated
application values to the platform chart. Route paths default to `/<app>` and
`/<app>/api`; explicit route paths override these defaults. Python and PyYAML are required:

```powershell
$gatewayOrigin = 'https://platform-gateway.<tailnet>.ts.net'
python C:/prog/home-platform/scripts/application-gateway-values.py platform-values.yaml --release gugum --origin $gatewayOrigin | helm template home-platform C:/prog/home-platform/helm/home-platform -n platform -f -
```

Use the actual application Helm release name, the exact reviewed HTTPS application
origin, and `--platform-namespace` when different from `platform`. When the application
release namespace differs from its release name, also pass `--namespace <namespace>`.
If Authentik uses a separate hostname, supply its HTTPS origin with `--auth-origin`;
otherwise it defaults to the application origin. The chart checks the generated
provider origin against `authorization.domain` and the Authentik base URL against
`authorization.authHost` when authorization is enabled.
Do not override the generated blueprint or its origin independently. Supply the
operator's reviewed domain, Tailscale/TLS values, enablement and policy acknowledgment
separately. This example only renders; it does not enable or apply the gateway.

The transformer generates an application-owned blueprint using the application name,
groups, forward-auth provider and group binding. It does not create credentials.
Verify its import and ensure only authorized users belong to the application group.
The shared platform currently accepts one application declaration at a time.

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

When switching from the external blueprint ConfigMap to the generated inline blueprint,
explicitly clear `identity.authentik.applicationBlueprintConfigMap` in the
platform release, including when using `--reuse-values`. The chart rejects both
options together. Retain the old ConfigMap and a tested rollback path until the
new import and application access have been verified.
