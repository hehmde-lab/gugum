# Gugum user stories

These are the accepted product requirements. For implementation details see the [README](../README.md). Future work is in the [backlog](backlog.md). The interface uses Ukrainian throughout.

## US-01 — Family collections and access control

As a family member, I can create a collection and control who can view or contribute to it, so private memories remain private.

### Acceptance criteria

- A global **Family memories** collection exists and all authenticated family members can view and contribute to it.
- Any authenticated user can create a private collection and becomes its owner.
- Every user also has one **З телефона** collection. Only its owner can access it. This collection cannot be shared or removed. Its lock and **Лише для вас** distinguish it from ordinary collections with the same name.
- A collection owner can grant `VIEW` or `CONTRIBUTE` access to a person or to an application role. The picker shows account names and distinguishes people with the same name. Grants still use local email addresses or stable platform subjects.
- Only collection owners can manage a private collection's access list. Application owners can manage the global collection.
- The access-management view shows the current owner and every explicit user or role grant. It prevents adding a duplicate grant or a permission already covered by a stronger effective permission. The API enforces the same rule.
- A collection manager can remove an explicit user or role grant from the current-access list only after confirming the action. The implicit collection owner and the global family access cannot be removed this way.

## US-02 — Browse memories by collection

As a family member, I can see the collections available to me and browse their memories, so I can find shared and private moments separately.

### Acceptance criteria

- Opening Gugum from Authentik or signing in locally takes family members directly to Memories. Authentik handles switching between applications.
- The UI lists only collections the signed-in user can access.
- The account menu, memory bylines, viewer, trash and sharing dialogs show account names. A name change also updates the label on earlier memories.
- Selecting a collection displays only its accessible memories and media.
- The user can create a memory only in a collection where they have `CONTRIBUTE` access.

## US-03 — Download memory media

As a family member, I can download a photo or video from a memory I can view, so I can keep a personal copy.

### Acceptance criteria

- Each ready image or video has a download action in the UI.
- Download URLs remain signed, short-lived, and available only after backend authorization.
- In **All memories**, viewers and contributors can select several memories and download every ready attached file with one action. Contributors additionally see the bulk-delete action.

## US-04 — Focused creation and access dialogs

As a family member, I can open a focused dialog to add a memory, create a collection, or change collection access, so browsing memories remains calm and uncluttered.

### Acceptance criteria

- The collection name opens a menu for switching collections or creating a new one. The creation form opens in a floating dialog and the newly created collection becomes selected after success.
- A contributor opens the **Add memory** dialog from the selected collection. The dialog clearly states the target collection and contains an album choice, title, optional description, and media-picker fields. **З телефона** permits existing albums only, including **Спогади без альбому**.
- A collection manager uses one **Access** action at the top right to review existing access and grant a user or role `VIEW` or `CONTRIBUTE` access.
- Dialogs visually separate an action from the browse view with a dimmed background, have a visible close control, close with `Escape` or a click outside, and use explicit cancel/complete actions.
- Forms and their validation errors remain inside the relevant dialog. The collection page does not contain permanently expanded create or access forms, and the overview header does not repeat the active “Latest”/“All memories” tab label.

## US-05 — Delete memories safely

As a contributor, I can delete a memory in a collection I can change, so incorrect or unwanted moments can be removed.

### Acceptance criteria

- A user with `CONTRIBUTE` access sees a delete action for each memory in both memory views. View-only users do not.
- Deletion requires an explicit confirmation explaining that the memory will move to **Видалені спогади**, can be restored for seven days, and will then be permanently removed.
- The backend requires `CONTRIBUTE` access and moves the memory to the collection's deleted-memories bucket according to US-11 instead of immediately deleting its metadata or Silo objects.

## US-06 — Albums inside collections

As a family member, I can organize memories in albums within a collection, so related moments are easier to browse.

Every collection includes the system album **Спогади без альбому**. The API identifies it with the special album ID `0`, so a memory can be intentionally kept outside a named album while retaining its required persisted album relationship.

### Acceptance criteria

- An album belongs to one collection. Every memory belongs to one or more albums in that collection. Album access always inherits the collection’s access rules. A memory with no named album belongs only to the system no-album album.
- A user with `CONTRIBUTE` access must select an existing album or create a new album while adding a memory, including a text-only memory or a package of multiple media files.
- In **З телефона**, new named albums are created only when confirming a folder assignment in the Android sync feature. Assigned albums must be disconnected before deletion. Disconnecting keeps the album and memories. Existing photos require explicit opt-in. A browser has no folder or device controls.
- Contributors can add individual files and multiple folders to one batch. They can select folders in succession or drop several together. Gugum includes photos and videos from subfolders and skips unsupported files. If a folder has no supported media, Gugum explains this and keeps earlier selections. An empty batch cannot create an album or memory. Clearing the selection allows a text-only memory.
- Each file selected for upload after [duplicate review](#us-duplicates-01--review-repeated-files-before-upload) becomes its own memory in the selected or newly created album. Each new memory uses the entered memory title. The upload dialog identifies selected files by name. While browsing, the original filename appears only in the focused viewer beside the download action.
- The collection view shows an album grid before the memory views. Desktop displays four albums per page with previous/next controls. On mobile, the two-column album grid shows four albums at a time and exposes its compact drag slider only when additional album pages are available. Albums are ordered from the largest number of memories to the smallest. The separate **All albums** action returns to the unfiltered collection view. It is active by default and visibly marks every displayed album as selected.
- When a named album is open, contributors can use the pencil on its exposed right-hand page to rename it, change its cover or delete the album. Viewers and the system album have no edit button.
- Choosing a cover returns to the main grid to pick a photo or video from the album. Cancelling keeps the existing cover. If no chosen preview is available, the album uses an available image, a video preview or a neutral placeholder. The cover opens slightly on hover or keyboard focus. A selected album stays open at 45 degrees, revealing up to two more previews inside.
- Deleting an album requires confirmation. Memories keep their other album memberships. Those left without a named album move to **Спогади без альбому**. Deleting an album does not trash memories or restore deleted ones.
- No individual album is selected when a collection opens: the active **All albums** action visibly selects every displayed album. Opening an album switches to its filtered **All memories** grid, changes the **All memories** tab label to the album name, and clearly marks the selected album. The **Latest** update list follows that current album selection and returns to every album when **All albums** is active. In **All memories**, every media file is rendered as an individual grid item, including files that belong to an album. Users can return to the unfiltered collection view. Album names are shown in the focused memory viewer only, not on individual memory previews.

## US-DUPLICATES-01 — Review repeated files before upload

As a contributor, I can reuse an existing memory in another album or save a separate copy with its own story.

### Acceptance criteria

- Before creating an album or upload draft, Gugum checks for identical files in the selection and in the chosen collection. Renaming a file still yields a match. Files with different contents remain separate even when their names, dates and sizes coincide. Text-only memories bypass this check.
- Only contributors can check for duplicates. Pending uploads, deleted memories and other collections stay out of the results.
- When there are no matches and the check is complete, saving continues automatically. Otherwise the contributor can review matches, see the effect on the upload and go back to change the selection.
- By default, existing files are skipped and a new file selected several times is uploaded once. Skipping everything creates no empty album or memory. Choosing to keep a copy creates a separate memory with its own original.
- A contributor can add a matching memory to a named album without uploading it again. The existing title, description, dates, uploader and other named albums stay intact. The action applies to the entire memory, including any additional files. **Спогади без альбому** is never a destination for this action.
- Gugum warns when older files still need checking. Access failures stop the operation. If two contributors upload the same file at once, the check can report a match after upload. Both memories remain available.

## US-07 — View a memory in focus

As a family member, I can open a memory in a focused viewer, so I can enjoy its media and details without cluttering the browse view.

### Acceptance criteria

- **Latest** and **All memories** show the newest memories first, including within albums. The displayed date, scroll label, sort order and date filter use the capture date when available, then the original file's last modification date, then the date the memory was added.
- The date filter shows only a small calendar icon and the current start and end dates in small text on its right. Opening it reveals a horizontal slider with each date under its handle. The full span covers the collection's browsable memories, including dates outside the loaded pages. When the collection is empty, the calendar icon appears alone.
- A date range limits results and counts to the displayed calendar days, including both endpoints. Either endpoint can be left open. Clearing the range restores all dates.
- The **Latest** tab shows up to five recent memories as a vertical update list with media preview, title, date, creator, and a short description when provided.
- The compact count in the memories header reflects the active tab: the displayed Latest entries or the current filtered All memories result, rather than the collection-wide total.
- The **All memories** tab shows three memories per row on phones, with up to four rows visible. Each card shows a media preview, title and creation date. A thin edge slider and date label appear during scrolling and disappear when movement ends. A horizontal finger swipe or mouse drag anywhere in the grid changes the page.
- Opening a preview shows a photocard with the description on a yellow note. The full-display control hides the details to fill the viewport with the media. The reader can return to the same card.
- The viewer shows the memory description when provided, creator, attached media, and relevant download and deletion actions. It labels the selected file's capture date, file modification date or memory addition date **Створено**, in that order of preference. It shows **Додано** separately with the addition date and contributor. It also shows dimensions, camera and video duration when available.
- A contributor can update the memory name and optional description directly in the viewer. Changes save when a field loses focus, and a view-only user cannot edit them.
- The viewer uses left/right navigation controls for neighbouring memories on desktop and a seamless horizontal finger swipe on mobile. Mobile does not show navigation arrows. Blurred previews of neighbouring memories appear beside the current media while swiping.
- When the viewer is opened from an album, it shows the focused memory's ordered position and the album total (for example, `65 / 120`), including in immersive view.
- Once the current image original has loaded, the client preloads the small previews for the next two memories and may preload one next image original at low priority. It skips the original preload when the browser requests reduced data use or reports a 2G-class connection, and cancels obsolete preloads when navigation changes.
- The viewer closes with its visible close control, `Escape`, or a click outside it.

## US-08 — Act on several memories

As a contributor, I can choose several moments in the **All memories** grid and remove them together, so I can correct a group of unwanted moments efficiently.

### Acceptance criteria

- Each memory preview has a small selection circle in its upper-right corner. Any viewer can use it to download selected ready files. Only contributors can delete selected memories.
- The action panel appears above the grid only when at least one memory is selected. It shows the count and lets the user clear the selection or download it. With one memory selected the user can also open it in the viewer. Contributors can add the selected memories to another album, move them there or delete them.
- When viewing a specific album, the action panel also lets the user select every active memory in that album within the chosen date range, including ones not yet loaded into the grid. It is not shown for the unfiltered All memories view.
- Bulk album changes follow the drag-and-drop membership rules for every selected memory: adding places it in the selected album, while moving leaves it only in that album.
- Bulk deletion requires one explicit confirmation, clearly explaining that every selected memory will move to **Видалені спогади**, can be restored for seven days, and will then be permanently removed with its attached media.
- The backend authorizes every memory and moves it to the bucket through the `CONTRIBUTE`-protected deletion path.

## US-09 — Organize a memory across albums

As a contributor, I can drag a memory from the All memories grid onto an album, so I can organize it without copying its media.

### Acceptance criteria

- Only a contributor can drag memory cards or change album memberships. The backend enforces `CONTRIBUTE` and same-collection membership.
- Dropping a memory from **Спогади без альбому** asks for confirmation, then replaces its no-album relation with the target album relation.
- Dropping a memory already in another named album offers **Add to album** (a second relation) or **Move here** (the target becomes its only relation). No action creates a second memory, asset, or Silo object.
- A memory is represented once in the unfiltered All memories view, regardless of how many album relations it has.

## US-10 — Delete from an album safely

As a contributor, when deleting a memory from a named album where it exists in several albums, I can remove only that album relation or move the whole memory to deleted memories.

### Acceptance criteria

- In a named-album view, a multi-album memory offers **Remove only from this album** and **Move to deleted memories**.
- Relation-only removal preserves metadata and Silo media. If it removes the last named relation, the backend assigns the system no-album relation.
- Moving the whole memory to deleted memories preserves all of its album memberships for restoration and follows US-11.
- In the unfiltered **All memories** view, deleting a memory moves it to the collection's deleted-memories bucket according to US-11.

## US-11 — Move deleted memories to a recoverable bucket

As a contributor, I can move an unwanted memory to a deleted-memories bucket instead of destroying it immediately, so accidental deletion can be undone.

### Acceptance criteria

- Each collection has its own **Видалені спогади** bucket. It is not an album and does not count as an album membership.
- Deleting a memory from the unfiltered **All memories** view, the **Latest** view, focused viewer, or bulk action moves the memory to that collection's bucket.
- Moving a memory to the bucket preserves its metadata, album memberships, assets, and private Silo objects. It records who deleted it and when.
- A memory remains recoverable for seven full days from its recorded deletion time. The retention deadline is calculated by the backend and is not extended by viewing the memory.
- A deleted memory disappears from normal collection browsing, album counts and covers, latest-memory results, search or filtering results, bulk downloads, and navigation between active memories.
- The delete confirmation clearly says that the memory will move to **Видалені спогади**, can be restored for seven days, and will then be permanently deleted with its media.
- Moving several selected memories to the bucket requires one confirmation and applies independently to every authorized memory.
- The backend requires `CONTRIBUTE` access to the collection for both individual and bulk deletion and never relies on the frontend to hide deleted records.

## US-12 — Browse and restore deleted memories

As a contributor, I can review and restore memories from a collection's deleted-memories bucket, so I can recover moments removed by mistake.

### Acceptance criteria

- A contributor can open **Видалені спогади** from a compact icon in the selected collection header. It opens in a focused dialog. A view-only user cannot see the icon or retrieve its contents through the API.
- The bucket loads one page of recoverable memories at a time for the selected collection, starting with the most recently deleted.
- A contributor can select individual memories, a whole page or all recoverable memories across pages. Selections persist while changing pages. Clearing the selection deselects everything. A selection excludes later arrivals, including memories restored and moved back to the bucket after selection.
- Each item shows its preview when available, title, deletion date, the family member who deleted it, and the permanent-deletion date.
- A contributor can restore one memory or several selected memories.
- Restoring returns the memory to all album memberships it had when deleted. If none remain valid, it is restored to **Спогади без альбому**.
- Restored memories and their ready assets become available again in normal collection browsing and downloads without copying metadata or Silo objects.
- A restore failure leaves the memory in the bucket and shows a clear Ukrainian error message.

## US-13 — Permanently delete memories from the bucket

As a contributor, I can permanently delete memories from the deleted-memories bucket, so unwanted content and its media storage can be removed deliberately.

### Acceptance criteria

- Permanent deletion is available only inside **Видалені спогади** and requires `CONTRIBUTE` access to the collection.
- The confirmation distinguishes permanent deletion from moving to the bucket and explicitly states that the action cannot be undone.
- A contributor can permanently delete one memory or several selected memories with one confirmation.
- The backend authorizes every selected memory before deletion, deletes every associated Silo object, and only then removes asset metadata, album relations, and the memory record.
- If media-object deletion fails, the backend does not report the memory as permanently deleted and keeps enough metadata for a safe retry or reconciliation.
- A scheduled backend cleanup permanently deletes memories whose seven-day retention deadline has passed, using the same safe media and metadata deletion lifecycle as an explicit permanent deletion.
- Expired memories cannot be restored. If the deadline passes while the bucket is open, a restore request is rejected and the UI refreshes the bucket with a clear Ukrainian explanation.
- The bucket shows a clear empty state when it contains no deleted memories.

## US-14 — Local owner administration

This story applies to local accounts. Platform accounts and membership are managed in Authentik.

As the family owner, I can open a separate administration space to add family members, so account setup stays outside the family-memory experience.

### Acceptance criteria

- The administration space is available at `/admin` in development and `/gugum/admin` under the production base path. It has a return action to Memories. The Memories screen has no link to administration.
- Only an authenticated application `OWNER` can open the administration space or create an account. The backend enforces the same role requirement independently of the UI.
- The space lists existing accounts by name and role, and lets the owner add a new member using only an email address.
- Creating an account generates a high-entropy 24-character temporary password on the backend. Gugum stores only its BCrypt hash and shows the plaintext password to the owner once, with a copy action.
- The generated password is never persisted in browser storage, written to application logs, or included in user-list responses.

## US-PEOPLE-01 — Find photos of someone in a collection

As a family member, I can find photos of the same person or pet together and name the whole group once.

### Acceptance criteria

- The nightly job at 03:00 UTC and manual runs from Atlas automatically discover ready images in all collections. No one selects photos for processing. Videos and deleted memories are excluded.
- Recognition groups similar detections from different photos within the same collection before anyone has named them. Unnamed groups have individual labels such as «Людина 1» or «Собака 1». There are no species filters.
- Recognition can group several people from one photo independently. Automatic groups with only one photo remain available for future matching and stay out of regular group lists. Viewers can review these detections in «Без групи», compare the closest compatible groups, choose another group, create a named group or dismiss a mistaken detection.
- In «Без групи», viewers can compare two detections of the same animal species from different photos side by side and create one unnamed group. The group is visible across the collection and can be named later.
- Overlapping detections of the same animal can collapse into one tag. Viewers can compare suggested animal groups side by side, reject a pair or confirm a collection-wide merge.
- Anyone who can view a collection can review a group's photos, name or rename the whole group, combine groups, move individual detections or dismiss mistakes. These edits apply across the collection and do not change access to memories.
- The album panel switches between «Альбоми» and «Знайомі». Switching back to albums keeps the selected filter, count and clear action visible. The filter intersects with albums, counts each photo once and suppresses whole-memory bulk actions.
- Trashing a memory removes its recognition data. Restoring the photos makes them eligible for a new scan. Removing an album membership preserves groups. See [processing, retention and operations](face-recognition.md).
