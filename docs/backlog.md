# Backlog

## Security

- Replace the backend's MinIO root credentials with a dedicated, bucket-scoped service account. Grant it only the operations required for Gugum media objects in `gugum-media`, store its access key and secret in a separate Kubernetes Secret, and update the backend deployment to use that Secret.

## Media reliability

- Add retry, cancel, and scheduled reconciliation for stale `PENDING_UPLOAD` assets. Reconcile database records with MinIO, complete successfully uploaded objects where safe, and remove expired orphaned metadata and objects.
- Fix the frontend file-selection reset bug: after saving a memory, clear both the selected-files state and the native file input so the previous image is not displayed as selected while only the title and description are submitted.
- Let a user retry a failed media download without leaving the memory view, with a clear error message when the signed URL has expired or the request fails.

## Collection and memory experience

- Make a memory description optional in the API and UI.
- Replace the inline “new collection” form with a button that opens a floating creation dialog and automatically selects the newly created collection after success.
- Let users with `CONTRIBUTE` access remove an image or video from a memory in that collection, including deleting the corresponding MinIO object and metadata safely.
