# Gugum shared API and Android sync

The Android host opens the deployed Gugum web application through the shared portal. All browser features work without a packaged extension or mobile OAuth client. For automatic photo sync, install an APK containing the reviewed Gugum extension. Close the portal tab, open Gugum under device extensions and authorize the intended account. Browser sign-out does not disconnect sync. Sign out of extensions separately.

The browser and the native extension use the same private HTTPS API at `/gugum/api/`. Browser requests carry the Authentik session cookie. Writes still require the exact HTTPS Origin and CSRF cookie/header pair. The native extension sends its Gugum bearer token without cookies or Origin. Home Platform chooses authentication by the presence of Authorization and rejects ambiguous credentials. The gateway rewrites both successful requests to the same `/api/` controllers.

Gugum sets `gateway.mobile.enabled: true`. The application chart selects the sole API component (`backend`), client `gugum-mobile` and production callback `lab.hehmde.mobile:/oauth2redirect/gugum`. Registration leaves routes closed. For browser-only deployments set `gateway.mobile.enabled: false` before registration. Keep production mobile routes closed until an isolated deployment verifies the signed claims against real tokens, account equivalence, cross-app rejection, header stripping, private network isolation and permission removal on refresh. Use Home Platform’s `scripts/setup-application.sh` for registration, upgrades and activation. After a role or membership change, an issued access token can retain its previous privileges until expiry, up to five minutes plus the validator’s clock tolerance. Revoking a refresh grant alone leaves existing access tokens valid until expiry.

The backend trusts the isolated gateway to remove client assertions and forward the verified Authentik UID and app groups. Never expose the backend to a client network. Direct access would allow forged identity. For Android the gateway also strips credentials and supplies one `X-Platform-Mobile: gugum-mobile`. This identifies the client grant. It does not identify a physical phone. Only the platform profile with `PLATFORM_MOBILE_CLIENT_ID=gugum-mobile` accepts it. Mobile requests may use collections and their subresources, sync, and GET requests to `auth/me`, `auth/mode` and `users`. The server still checks upload subjects and resource permissions.

A phone collection has `phone: true`, `canManage: false` and `canContribute: true` for its sole owner. Use its ID to identify it. Grant changes and ordinary album creation are forbidden.

## Sync

All operations below are relative to `/gugum/api/me/sync`. Every method requires the verified Android grant, including GET. Browser administrators and local accounts cannot use sync. Installation, assignment, source and request IDs are UUIDs. An installation ID grants no access. The caller can manage only its authenticated account’s installations. Support for independent grant revocation per device has not been verified. Revoke all of the account’s mobile authorizations in Authentik for a lost phone, invalidate sessions and verify denial. Disconnecting a folder or installation alone only stops its sync attempts.

| Operation | Request and result |
|---|---|
| GET | Returns `collectionId`, named `albums` (id, name), `installations` (id, label) and `assignments` (id, installationId, sourceId, label, albumId, enabled, revision, lastImport). |
| POST /installations | Send `id` and `label`. A retry updates the label. A disconnected installation needs a fresh ID. |
| POST /assignments | Send `installationId`, `sourceId`, a friendly `label` and either `albumId` or `newAlbumName`. A matching retry returns the original assignment. Use a fresh source ID and baseline after disconnect. |
| PATCH /assignments/{id} | Send `enabled` and current `revision`. Returns updated assignment. |
| DELETE /assignments/{id}?revision=N | Disconnect and retain uploaded memories. |
| DELETE /installations/{id} | Disconnect all the installation’s mappings. |
| POST /assignments/{id}/uploads | Send `revision`, `requestId`, `fileName`, `contentType`, `sizeBytes`. Reuse exactly the same fields to recover a lost receipt. |
| PUT /assignments/{id}/uploads/{requestId} | Stream the photo with a matching Content-Length when the receipt is PENDING. Both upload operations return `requestId`, `status` and nullable `memoryId`. |

READY means a specific memory is in the destination. SUPPRESSED means the original memory was removed from the destination or trashed. Treat both as terminal. An assignment revision conflict requires refreshing state. Uploads use the configured per-file limit and shared concurrency limit. An additional account storage quota is not enforced.

The server keeps completed receipts including the destination, file metadata, SHA-256 and byte count after permanent deletion to prevent automatic reimports to that album. A manual upload can explicitly add another copy. Retain the ledger during recovery. Unadopted objects are eligible for private storage cleanup after two hours.

## Upgrading across V32

**Schedule downtime before starting any V32 backend.** Use Home Platform’s staged `scripts/setup-application.sh register --app gugum --allow-route-downtime` with the **current pre-V32** image digests and a reviewed local values override setting `components.backend.replicas` to zero. This maintenance registration must close all routes, including browser routes, and drain every old backend replica. Suspend any automatic restart or deployment that could restore an old replica. Confirm zero old processes and connections before allowing Flyway to migrate. A rolling or mixed-version update across this boundary is unsafe because older versions treat phone collections as ordinary shareable collections.

With routes still closed, repeat registration with the reviewed V32-compatible image digests and normal replica count. Keep the release closed if registration or migration fails. Check that every account has one phone collection and one system album in it. Verify owner browsing, foreign-account denial and rejection of grants and direct album creation before reopening browser routes. Leave mobile disabled until its separate checks pass. Existing accounts missing a phone collection are repaired transactionally on authenticated access.

## Recovery

Before rollout, verify a coordinated PostgreSQL and private object backup. On incident, disable bearer access first and preserve browser routing where safe. Keep migrations V32 and V33 in place and roll forward with a corrected compatible backend. **Do not run a pre-V32 backend on migrated data** because it cannot enforce the phone collection restrictions. For full disaster recovery restore the matching database and object snapshots together with routes closed, then verify owner-only visibility, receipts and signed media access before reopening.
