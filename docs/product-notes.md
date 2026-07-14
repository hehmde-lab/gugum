# Product notes

The detailed current contract is in [architecture.md](architecture.md); accepted requirements are in [user-stories.md](user-stories.md). This document records the product principles that should guide new work.

## Product goal

As a family member, I want to store, organize, and browse family memories safely, so important moments remain available to the people I choose.

## Current scope

- The first release is a single-family experience with `OWNER` and `MEMBER` roles.
- A global family collection is available to every authenticated user. Users can also own private collections and grant `VIEW` or `CONTRIBUTE` access to people or roles.
- Memories may have photo/video assets and may be grouped into albums. The media bytes remain outside MySQL in private MinIO storage.
- A multi-file addition creates separate memories. An enabled-by-default switch can group that package in a newly created album; album creation is not a standalone browse-screen action.
- Family members can browse a latest-memory list or an all-media grid. The grid must show every media file as its own item, including assets that belong to an album.
- The deployment path remains containerized and self-hosted: local PC first, then a Raspberry Pi with USB-attached MinIO storage.

## Interaction principles

- Browsing collections and memories is the primary screen; creation and permission changes must not permanently occupy it.
- Adding a memory, creating a collection, and managing collection access use focused floating dialogs with a dimmed backdrop.
- Dialogs have a clear title, a close action, keyboard `Escape` support, click-outside dismissal, and visible cancel/complete actions.
- Album cards use one large primary media preview with a small preview strip beneath it, so a family can recognize an album without a dense collage.
- UI copy is Ukrainian, direct, and calm. Destructive actions require a confirmation that explains their effect.
