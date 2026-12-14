# Working on Gugum

Start with the [README](README.md), [accepted user stories](docs/user-stories.md) and [backlog](docs/backlog.md). For deployment read the [gateway procedure](GATEWAY.md) and [platform contract](https://github.com/hehmde-lab/agent-team/blob/main/docs/platform-contract.md). Follow the [shared team instructions](https://github.com/hehmde-lab/agent-team/blob/main/AGENTS.md) and applicable skills in the agent-team checkout.

## Product and engineering rules

- Design for one family. Keep every user-facing string in Ukrainian. Use calm browsing screens, focused dialogs for creation and access management, and explicit confirmation of destructive actions. Keep the interface responsive and use purpose-built artwork where helpful.
- Keep the frontend and backend separate, with small focused modules. Test new APIs and business rules. After backend changes rebuild and restart the local backend before manual testing.
- Preserve collection permissions, distinct local and platform identities and server-side authorization. Check denied paths as well as successful ones.
- Every addition selects or creates an album, including the system no-album choice. A batch creates separate memories. Show each asset individually in the grid.
- Use new Flyway migrations for schema changes. Keep object keys, metadata, status and audit data in PostgreSQL. Keep bytes in private Silo storage.
- Generate keys server-side, authorize uploads through the backend and issue short-lived signed reads only after checking access. Never modify Silo files directly or disclose permanent credentials.
- Keep workloads, provisioning and gateway settings together in `platform-values.yaml`. Pass non-secret environment inputs separately. Use the restricted `gugum-platform-secret` for the platform backend. Keep secrets outside Git and Helm values.
- Update the README and applicable stories, backlog or release instructions with changes. Update shared documentation only for changes to the common design or contract.
- Follow team verification and delivery instructions for completed features. Preserve unrelated work.
