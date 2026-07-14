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

- An album belongs to one collection; every memory belongs to exactly one album in that collection. Album access always inherits the collection’s access rules.
- A user with `CONTRIBUTE` access must select an existing album or create a new album while adding a memory, including a text-only memory or a package of multiple media files.
- Each media file in the package becomes its own memory in the selected or newly created album. Each individual memory uses the entered memory title; its original filename appears only in the focused viewer beside the download action.
- The collection view shows an album grid before the memory views. It displays at most six albums at once, ordered from the largest number of memories to the smallest, with previous/next controls for more albums. The separate **All albums** action returns to the unfiltered collection view; it is active by default and visibly marks every displayed album as selected.
- An album cover uses the first available image as one large primary preview. A compact strip of the next available media previews appears below it; videos use a video preview and an album without media uses a neutral placeholder.
- No individual album is selected when a collection opens: the active **All albums** action visibly selects every displayed album. Opening an album switches to its filtered **All memories** grid, changes the **All memories** tab label to the album name, and clearly marks the selected album. The **Latest** update list always shows recent memories from every album. In **All memories**, every media file is rendered as an individual grid item, including files that belong to an album; users can return to the unfiltered collection view. Album names are shown in the focused memory viewer only, not on individual memory previews.

## US-07: View a memory in focus

As a family member, I can open a memory in a focused viewer, so I can enjoy its media and details without cluttering the browse view.

Acceptance criteria:

- The **Latest** tab shows up to five recent memories as a vertical update list with media preview, title, creation date, creator, and a short description when provided.
- The **All memories** tab has a viewport-fitting memory-preview grid showing up to twelve items at a time, limited to media preview, title, and creation date. A slim right-hand vertical slider pages through the grid, and a horizontal finger swipe or mouse drag anywhere in the grid changes the page.
- Selecting a preview opens a large viewer that stays within the viewport, with a blurred version of the selected media behind it.
- The viewer shows the memory description when provided, creator, attached media, and relevant download and deletion actions.
- A contributor can update the memory name and optional description directly in the viewer; changes save when a field loses focus, and a view-only user cannot edit them.
- The viewer uses only left/right navigation controls for neighbouring memories and shows blurred previews of those memories beside the current media.
- The viewer closes with its visible close control, `Escape`, or a click outside it.

## US-04: Focused creation and access dialogs

As a family member, I can open a focused dialog to add a memory, create a collection, or change collection access, so browsing memories remains calm and uncluttered.

Acceptance criteria:

- The collection sidebar contains a compact **New collection** action; its form opens in a floating dialog and the newly created collection becomes selected after success.
- A contributor opens the **Add memory** dialog from the selected collection. The dialog clearly states the target collection and contains an existing/new album choice, title, optional description, and media-picker fields.
- A collection manager opens the compact **Manage access** action positioned beside the collection-overview count; it opens a dialog to grant a user-by-email or role `VIEW`/`CONTRIBUTE` access.
- Dialogs visually separate an action from the browse view with a dimmed background, have a visible close control, close with `Escape` or a click outside, and use explicit cancel/complete actions.
- Forms and their validation errors remain inside the relevant dialog. The collection page does not contain permanently expanded create or access forms, and the overview header does not repeat the active “Latest”/“All memories” tab label.

## US-08: Act on several memories

As a contributor, I can choose several moments in the **All memories** grid and remove them together, so I can correct a group of unwanted moments efficiently.

Acceptance criteria:

- Each memory preview has a small selection circle in its upper-right corner for contributors; viewers cannot select or change memories.
- A compact action panel above the memory grid shows the number of selected memories and lets the contributor clear the selection or delete it.
- Bulk deletion requires one explicit confirmation, clearly explaining that every selected memory and its attached media will be permanently removed.
- The backend still authorizes and deletes every memory through its existing `CONTRIBUTE`-protected deletion path.
