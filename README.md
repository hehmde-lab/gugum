# Gugum

This repository is the starting point for the Gugum modular family web service.

Gugum is the name of the product and the repository.

## Stack
- Frontend: React + TypeScript + Vite
- Backend: Java 21 + Spring Boot
- Database: MySQL

## Repository layout
- backend/: Spring Boot application
- frontend/: React application
- docs/: future design and planning documents

## Getting started
1. Start MySQL with Docker Compose for local development.
2. Run the backend from the backend folder with Gradle.
3. Run the frontend from the frontend folder with Vite.
4. For Kubernetes, apply the manifests in the k8s folder after building the backend image.

## Raspberry Pi / home-server notes
- The current configuration is designed to stay lightweight and container-friendly.
- MySQL is kept in a separate container/pod to match the planned architecture.
- The backend defaults to an embedded H2 database for local development, and can be switched to MySQL through the k8s profile or environment variables.

## Next steps
- define the first family use cases
- design the core data model
- add authentication and authorization
- introduce a shared dashboard experience

