# Backlog

## Security

- Replace the backend's MinIO root credentials with a dedicated, bucket-scoped service account. Grant it only the operations required for Gugum media objects in `gugum-media`, store its access key and secret in a separate Kubernetes Secret, and update the backend deployment to use that Secret.
- Move the MySQL credentials out of the committed manifest into a separately created Kubernetes Secret. Use strong, unique passwords and restrict Secret read access to the workloads and administrators that require it.
- Encrypt the host-side persistent storage at rest: use BitLocker for Windows local development and LUKS2 for the Raspberry Pi data volume holding `/var/lib/gugum/mysql` and `/var/lib/gugum/minio`. Document boot-time volume unlocking and an offline recovery-key procedure.
- Restrict host access to the MySQL and MinIO storage directories: use dedicated non-admin accounts, do not expose the directories through SMB/NFS, and apply owner-only filesystem permissions on the Raspberry Pi. Document that host root/Docker/Kubernetes administrators remain trusted and can read mounted data.
- Add encrypted, tested backups for both MySQL and MinIO. Keep at least one backup separate from the host, retain an offline recovery key, and document byte-preserving restore verification for Ukrainian text.
- Evaluate application-level encryption at rest for the higher-threat deployment profile: MinIO server-side encryption backed by a separately hosted KMS and MySQL InnoDB encryption with durable key management. Do not enable either without a tested key backup, recovery, rotation, and restore process.

## Media reliability

- Add retry, cancel, and scheduled reconciliation for stale `PENDING_UPLOAD` assets. Reconcile database records with MinIO, complete successfully uploaded objects where safe, and remove expired orphaned metadata and objects.
- Let a user retry a failed media download without leaving the memory view, with a clear error message when the signed URL has expired or the request fails.
- Fix media icon on mobile
- 0.0 MB = show kbs

## US

- Creation time metadata
- More multiple-memories functionality
- Last memories by album
- Show current album number of memories
- Design drag memories as "Конверти"
- Slide between full-view memories on mobile

## Bugs

- Any 401 results in log out
- Incorrect login incorrect message
- Make memory move question more clear
- Remove slider when there are less then 1 block of items
- Reload memories button reloads the whole page

## Optimisation

- Do not load all items at once on album grid
- Load less quality for memories preview. For videos load preview frame only
