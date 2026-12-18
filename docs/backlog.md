# Gugum backlog

**Planned** work and reported issues to reproduce. See the [user stories](user-stories.md) for accepted behavior.

## Progressive web app

### US-PWA-01 — Install Gugum from a phone browser

As a family member, I can install Gugum from my phone browser to my home screen, so I can open it like a private app without an App Store release.

#### Acceptance criteria

- Gugum provides a web app manifest with Ukrainian name and short name, purpose-built icon assets, theme colours, the `/gugum` start URL, and standalone display mode.
- Supported browsers present their normal install or **Add to Home Screen** option. The installed app opens without the usual browser address bar where the platform supports it.
- The manifest, icons, and service worker work correctly when Gugum is hosted beneath the `/gugum` path rather than at the domain root.
- A service worker caches only the static application shell and versioned frontend assets. Authenticated API responses, bearer tokens, signed media URLs, and family-media bytes are never stored in shared offline caches.
- Opening the installed app without a network connection shows a clear Ukrainian offline state and does not display stale private memory data as current.
- Logout clears any user-specific in-memory state as it does in the browser. Installing the app does not weaken the existing authentication or signed-media authorization rules.

## Security

- Add an integration test that proves the Kubernetes `gugum_app` account cannot access another application's database
  and the Gugum Silo account cannot list or read another application's bucket.
- Add application-aware backup/restore verification that checks Flyway state, Ukrainian text, asset/object parity,
  previews, signed URLs, and deleted-memory retention against backups produced by `home-platform`.

## Media reliability

- Add upload retry and cancellation. Design durable ownership or a journal for upload attempts, then reconcile and safely remove orphan objects left by crashes, failed database commits or failed cleanup. Preserve legacy pending records and avoid racing active or committed uploads.
- Let a user retry a failed media download without leaving the memory view, with a clear error message when the signed URL has expired or the request fails.
- Show small files in KB instead of rounding them to 0.0 MB.

## Local accounts

### US-AUTH-01 — Change a temporary password

As a family member, I can replace the temporary password issued by the owner with my own password, so only I know the long-term credential for my Gugum account.

#### Acceptance criteria

- An owner-created account is marked as requiring a password change. The generated temporary password is shown to the owner once only and is never stored, logged, or returned by later API calls.
- A user signing in with a password that requires changing is taken directly to a focused Ukrainian password-change screen before they can access memories or other protected APIs.
- The user provides the temporary password and a new password twice. The new password follows the current password policy and cannot be saved when confirmation differs.
- On successful change, the backend replaces only the BCrypt password hash, clears the password-change requirement, and invalidates any active sessions for that account.
- An owner can issue a fresh temporary password for an existing member. That immediately invalidates the previous password and requires a change at the next login.
- All password-change and reset operations are authorized and rate-limited. Password values never appear in responses, browser storage, logs, error messages, or audit records.

## Browsing and accounts

- Evaluate [face and appearance suggestions](face-recognition.md#verification) on a consented holdout set and measure CPU, peak memory and throughput on the target ARM64 server.
- Show creation time metadata.
- Review token lifetime and session renewal.
- Allow removal of empty collections.
- Add a select-all action for deleted memories.
- Preserve the current browsing position across a page reload.
- Support removing a single asset without deleting the whole memory.

## Reports to reproduce

- Check local login errors and session handling on generic 401 responses. The client already checks the invalid-session header in local mode.
- Clarify the confirmation for moving memories between albums.
- Hide the slider when the grid fits in one block.
- Investigate full-page reloads during manual refresh and preview loading.
- Check why missing endpoints can return 401.
- Fix cropped space icons.

## Optimisation

### US-OPT-07 — Measure performance on self-hosted hardware

As the service owner, I can detect a memory-loading regression before deployment, so optimisations remain effective
on the target server.

#### Acceptance criteria

- A repeatable benchmark fixture contains at least 10,000 active memories, 20,000 ready assets, 200 albums,
  multi-album memberships, and deleted records.
- The documented benchmark measures first album-summary page, first Latest response, first All memories preview chunk,
  next preview chunk, focused-memory details, SQL statement count, response bytes, and time to first visible preview.
- On the recorded server profile over the local network, the p95 backend time for each first-page metadata
  endpoint is below one second and the first visible preview appears within 2.5 seconds after collection selection.
- CI runs a smaller deterministic performance smoke test and fails when endpoint query counts become unbounded or
  median execution time regresses by more than 25 percent from the stored baseline without an approved baseline
  update.
- Operational metrics expose endpoint latency, database time, signed-URL creation time, preview queue depth,
  processing failures, and bytes returned. Metrics and logs do not expose bearer tokens, signed query strings,
  original filenames, or Silo object keys.
- The README records the measured environment, dataset, results, and any intentionally accepted
  deviation when these stories are implemented.
