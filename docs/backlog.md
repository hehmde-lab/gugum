# Backlog

## Progressive web app

### US-PWA-01: Install Gugum from a phone browser

As a family member, I can install Gugum from my phone browser to my home screen, so I can open it like a private app without an App Store release.

Acceptance criteria:

- Gugum provides a web app manifest with Ukrainian name and short name, purpose-built icon assets, theme colours, the `/gugum` start URL, and standalone display mode.
- Supported browsers present their normal install or **Add to Home Screen** option; the installed app opens without the usual browser address bar where the platform supports it.
- The manifest, icons, and service worker work correctly when Gugum is hosted beneath the `/gugum` path rather than at the domain root.
- A service worker caches only the static application shell and versioned frontend assets. Authenticated API responses, bearer tokens, signed media URLs, and family-media bytes are never stored in shared offline caches.
- Opening the installed app without a network connection shows a clear Ukrainian offline state and does not display stale private memory data as current.
- Logout clears any user-specific in-memory state as it does in the browser; installing the app does not weaken the existing authentication or signed-media authorization rules.

## Security

- Add an integration test that proves the Kubernetes `gugum_app` account cannot access another application's database
  and the Gugum MinIO account cannot list or read another application's bucket.
- Add application-aware backup/restore verification that checks Flyway state, Ukrainian text, asset/object parity,
  previews, signed URLs, and deleted-memory retention against backups produced by `home-platform`.

## Media reliability

- Add retry, cancel, and scheduled reconciliation for stale `PENDING_UPLOAD` assets. Reconcile database records with MinIO, complete successfully uploaded objects where safe, and remove expired orphaned metadata and objects.
- Let a user retry a failed media download without leaving the memory view, with a clear error message when the signed URL has expired or the request fails.
- 0.0 MB = show kbs

## US

### US-AUTH-01: Change a temporary password

As a family member, I can replace the temporary password issued by the owner with my own password, so only I know the long-term credential for my Gugum account.

Acceptance criteria:

- An owner-created account is marked as requiring a password change; the generated temporary password is shown to the owner once only and is never stored, logged, or returned by later API calls.
- A user signing in with a password that requires changing is taken directly to a focused Ukrainian password-change screen before they can access the hub, memories, or other protected APIs.
- The user provides the temporary password and a new password twice; the new password follows the current password policy and cannot be saved when confirmation differs.
- On successful change, the backend replaces only the BCrypt password hash, clears the password-change requirement, and invalidates any active sessions for that account.
- An owner can issue a fresh temporary password for an existing member; that immediately invalidates the previous password and requires a change at the next login.
- All password-change and reset operations are authorized and rate-limited. Password values never appear in responses, browser storage, logs, error messages, or audit records.

- Creation time metadata
- Last memories by album
- Show current album number of memories
- Slide between full-view memories on mobile
- Longer token liveness
- Ability to remove empty collections
- Select all trash
- Keep current memory view point on page reload

## Bugs

- Any 401 results in log out
- Incorrect login incorrect message
- Make memory move question more clear
- Remove slider when there are less then 1 block of items
- Reload memories button reloads the whole page
- Page reloads on preview load
- 401 for missing endpoint
- Uncroppped icons for spaces 

## Optimisation

### US-OPT-07: Measure performance on self-hosted hardware

As the service owner, I can detect a memory-loading regression before deployment, so optimisations remain effective
on the Raspberry Pi target rather than only on a developer PC.

Acceptance criteria:

- A repeatable benchmark fixture contains at least 10,000 active memories, 20,000 ready assets, 200 albums,
  multi-album memberships, and deleted records.
- The documented benchmark measures first album-summary page, first Latest response, first All memories preview chunk,
  next preview chunk, focused-memory details, SQL statement count, response bytes, and time to first visible preview.
- On the documented Raspberry Pi 5 profile over the local network, the p95 backend time for each first-page metadata
  endpoint is below one second and the first visible preview appears within 2.5 seconds after collection selection.
- CI runs a smaller deterministic performance smoke test and fails when endpoint query counts become unbounded or
  median execution time regresses by more than 25 percent from the stored baseline without an approved baseline
  update.
- Operational metrics expose endpoint latency, database time, signed-URL creation time, preview queue depth,
  processing failures, and bytes returned. Metrics and logs do not expose bearer tokens, signed query strings,
  original filenames, or MinIO object keys.
- The architecture document records the measured environment, dataset, results, and any intentionally accepted
  deviation when these stories are implemented.
