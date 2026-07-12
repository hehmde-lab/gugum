# AGENTS.md

## Project overview
This repository hosts Gugum, a modular family web service with:
- a React frontend for family-facing workflows
- a Java and Spring backend for APIs and business rules
- a MySQL database for shared family data

The first product focus is family memory storage. The initial version will support a single family experience and will require an authorization system with role-based access from the beginning.

## Current scaffold
The repo currently contains a minimal monorepo layout with:
- a backend starter using Java 21 and Spring Boot
- a frontend starter using React, TypeScript, and Vite
- a simple health endpoint and a starter UI

## Deployment context
- The service is intended to run on a home server, initially a local PC and later likely a Raspberry Pi 5.
- All services are expected to run as Kubernetes containers.
- Keep deployment decisions compatible with containerized, self-hosted environments.

## Working conventions
- Keep backend and frontend concerns separated.
- Prefer small, focused modules over large mixed components.
- Use clear naming and descriptive package structure.
- Add tests for new APIs and important business logic.
- Keep environment specific values in configuration files or environment variables.
- When the data model grows, introduce structured migrations rather than ad-hoc SQL changes.
- Design for a single-family first release, while keeping extension points for multi-family support later.
- Update this file when the repository direction changes.

## Suggested agent roles
- Product agent: define user stories, priorities, and acceptance criteria.
- Backend agent: implement APIs, persistence, authentication, and domain services.
- Frontend agent: implement UI flows, routing, and state management.
- Data agent: design schemas, reporting, and data quality rules.
- DevOps agent: deployments, Docker, CI/CD, Kubernetes, and observability.
