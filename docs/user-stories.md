# User stories

## US-01: Family collections and access control

As a family member, I can create a collection and control who can view or contribute to it, so private memories remain private.

Acceptance criteria:

- A global **Family memories** collection exists and all authenticated family members can view and contribute to it.
- Any authenticated user can create a private collection and becomes its owner.
- A collection owner can grant `VIEW` or `CONTRIBUTE` access to an existing user by email or to an application role.
- Only collection owners can manage a private collection's access list. Application owners can manage the global collection.

## US-02: Browse memories by collection

As a family member, I can see the collections available to me and browse their memories, so I can find shared and private moments separately.

Acceptance criteria:

- The UI lists only collections the signed-in user can access.
- Selecting a collection displays only its accessible memories and media.
- The user can create a memory only in a collection where they have `CONTRIBUTE` access.

## US-03: Download memory media

As a family member, I can download a photo or video from a memory I can view, so I can keep a personal copy.

Acceptance criteria:

- Each ready image or video has a download action in the UI.
- Download URLs remain signed, short-lived, and available only after backend authorization.
