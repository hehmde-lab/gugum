# User stories

## US-01: Family collections and access control

As a family member, I can create a collection and control who can view or contribute to it, so private memories remain private.

Acceptance criteria:

- A global **Family memories** collection exists and all authenticated family members can view and contribute to it.
- Any authenticated user can create a private collection and becomes its owner.
- A collection owner can grant `VIEW` or `CONTRIBUTE` access to an existing user by email or to an application role.
- Only collection owners can manage a private collection's access list. Application owners can manage the global collection.
- The access-management view shows the current owner and every explicit user or role grant. It prevents adding a duplicate grant or a permission already covered by a stronger effective permission; the API enforces the same rule.
- A collection manager can remove an explicit user or role grant from the current-access list only after confirming the action. The implicit collection owner and the global family access cannot be removed this way.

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

## US-05: Delete memories safely

As a contributor, I can delete a memory in a collection I can change, so incorrect or unwanted moments can be removed.

Acceptance criteria:

- A user with `CONTRIBUTE` access sees a delete action for each memory in both memory views; view-only users do not.
- Deletion requires an explicit confirmation that explains the memory and its attached media will be permanently removed.
- The backend requires `CONTRIBUTE` access, deletes each associated MinIO object, then deletes the media metadata and memory record.

## US-06: Albums inside collections

As a family member, I can organize memories in albums within a collection, so related moments are easier to browse.

Acceptance criteria:

- An album belongs to one collection; a memory belongs to zero or one album in that collection. Album access always inherits the collection’s access rules.
- An album is created only while a user with `CONTRIBUTE` access adds a package of two or more media files. The add-memory dialog shows an enabled-by-default switch to create an album for that package; no separate **New album** action is shown.
- Each media file in the package becomes its own memory. When the album switch is enabled, the entered title and description name and describe the album, while each individual memory title combines the package title with its file name.
- The collection view shows an album grid before the memory views. Its **All memories** item returns to the unfiltered collection view.
- An album cover uses the first available image as one large primary preview. A compact strip of the next available media previews appears below it; videos use a video preview and an album without media uses a neutral placeholder.
- Opening an album filters the latest and all-memory views to that album. In **All memories**, every media file is rendered as an individual tile, including files that belong to an album; users can return to the unfiltered collection view.

## US-04: Focused creation and access dialogs

As a family member, I can open a focused dialog to add a memory, create a collection, or change collection access, so browsing memories remains calm and uncluttered.

Acceptance criteria:

- The collection sidebar contains a compact **New collection** action; its form opens in a floating dialog and the newly created collection becomes selected after success.
- A contributor opens the **Add memory** dialog from the selected collection. The dialog clearly states the target collection and contains the title, description, and media-picker fields; after selecting multiple files it also shows the package-album switch.
- A collection manager opens the compact **Manage access** action positioned beside the collection-overview count; it opens a dialog to grant a user-by-email or role `VIEW`/`CONTRIBUTE` access.
- Dialogs visually separate an action from the browse view with a dimmed background, have a visible close control, close with `Escape` or a click outside, and use explicit cancel/complete actions.
- Forms and their validation errors remain inside the relevant dialog. The collection page does not contain permanently expanded create or access forms, and the overview header does not repeat the active “Latest”/“All memories” tab label.
