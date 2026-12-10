# Historical Gugum release transition

This compatibility chart was recovered from `helm/gugum` at Gugum commit
`a502b9b35c827b4732b86ef8233dbf6dbea1abb8`; its templates matched the installed
revision 7. Only image digest rendering and Silo credential-key names changed.
It keeps the historical Gugum release's ownership intact until the separate
application-chart ownership migration is rehearsed.

Use `--reuse-values` with `silo-rename-values.yaml`, after the platform Silo
service and renamed Secret keys have been provisioned. Compare a server-side
dry run with the installed release before upgrading; do not proceed if any
unrelated resources change. The image digests reference a published release,
but the private registry requires pull credentials or preloaded exact images.
Retain the previous release and image digests for rollback.
