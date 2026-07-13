# Gugum

This repository is the starting point for the Gugum modular family web service.

Gugum is the name of the product and the repository.

## Stack
- Frontend: React + TypeScript + Vite
- Backend: Java 21 + Spring Boot
- Database: MySQL
- Security: persisted owner/member accounts with BCrypt passwords and signed bearer tokens

## Repository layout
- backend/: Spring Boot application
- frontend/: React application
- docs/: future design and planning documents

## Getting started
1. Start MySQL with Docker Compose for local development.
2. Run the backend from the backend folder with Gradle.
3. Run the frontend from the frontend folder with Vite.
4. For Kubernetes, apply the manifests in the k8s folder after building the backend image.

For the first local Compose run, set `GUGUM_JWT_SECRET` (at least 32 characters), `GUGUM_BOOTSTRAP_OWNER_EMAIL`, and `GUGUM_BOOTSTRAP_OWNER_PASSWORD` (at least 12 characters) in your shell. The configured owner can log in through `POST /api/auth/login`; use the returned `Bearer` access token for protected endpoints.

Compose also starts MinIO for media storage. Set `MINIO_ROOT_USER` and `MINIO_ROOT_PASSWORD` before starting it; its data is stored on the PC in the ignored `local-storage/minio` directory. The MinIO console is available at `http://localhost:9001`.

## Raspberry Pi / home-server notes
- The current configuration is designed to stay lightweight and container-friendly.
- MySQL is kept in a separate container/pod to match the planned architecture.
- The backend defaults to an embedded H2 database for local development, and can be switched to MySQL through the k8s profile or environment variables.

## Next steps
- define the first family use cases
- design the core data model
- add the frontend login, account-management, and memory-browsing flows
- review the [backlog](docs/backlog.md) for follow-up hardening and product work
- introduce a shared dashboard experience

