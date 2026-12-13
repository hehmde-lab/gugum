# Gugum gateway configuration

These files declare Gugum's use of the shared gateway. The platform administrator
reviews and applies `platform-gateway-values.yaml` together with the platform's
own values; it is not a values file for the Gugum application release. Replace
the example domains in the Authelia rules with the exact gateway domain. The
shared platform currently accepts one application declaration at a time.

For Authentik, replace the example `external_host` in
`authentik-blueprint.yaml` with the exact HTTPS gateway origin. Put the resulting
file into the platform namespace as the `gugum-authentik-blueprint` ConfigMap,
using the distinct key `gugum.yaml`, before configuring the platform worker to
mount it. The file contains no credentials. Ensure the `gugum-users` group has
only authorized members, and verify that its application binding is active.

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
