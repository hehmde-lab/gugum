# Backlog

## Security

- Replace the backend's MinIO root credentials with a dedicated, bucket-scoped service account. Grant it only the operations required for Gugum media objects in `gugum-media`, store its access key and secret in a separate Kubernetes Secret, and update the backend deployment to use that Secret.
