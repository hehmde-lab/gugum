import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, Memory, MemoryPreviewChunk, Session } from '../../../api';
import { FeedContext, CachedFeed, BrowseCache, isAccessFailure } from '../useBrowseCache';
import { retainPreviewUrl, retainChunkPreviewUrls, retainLatestPreviewUrls } from '../previews';
import type { Navigation } from '../useCollectionNavigation';

async function loadPreviewPage(
  read: (cursor: string) => Promise<MemoryPreviewChunk>,
  cursor: string,
  group?: CachedFeed,
) {
  try {
    return { page: await read(cursor) };
  } catch (reason) {
    if (
      !group ||
      !cursor ||
      !(reason instanceof ApiError) ||
      reason.status !== 409 ||
      isAccessFailure(reason)
    )
      throw reason;
  }

  // Recognition may change between pages. Replay once with fresh cursors before replacing the grid.
  const chunks = new Map<string, MemoryPreviewChunk>();
  let page = await read('');
  chunks.set('', page);
  while (page.hasMore && page.nextCursor && chunks.size <= group.loadedCursors.length) {
    const next = page.nextCursor;
    if (chunks.has(next)) throw new Error('Повтор сторінки спогадів');
    page = await read(next);
    chunks.set(next, page);
  }
  const replacement = { chunks, loadedCursors: [...chunks.keys()] };
  // The viewer needs the successor of the previously last photo, even if its position moved.
  const lastCursor = group.loadedCursors[group.loadedCursors.length - 1];
  const previous = group.chunks.get(lastCursor)?.items;
  const lastAsset = previous?.[previous.length - 1]?.assetId;
  const items = [...chunks.values()].flatMap((chunk) => chunk.items);
  const index = lastAsset ? items.findIndex((item) => item.assetId === lastAsset) : -1;
  return { replacement, page: index < 0 ? page : { ...page, items: items.slice(index + 1) } };
}

export function useMemoryFeed(
  cache: BrowseCache,
  session: Session,
  { selectedCollectionId, selectedAlbumId, mediaTypeFilter, people, range }: Navigation,
) {
  const personId = people.active?.id;
  const personRevision = people.active ? people.revision : undefined;
  const {
    latestMemories,
    setLatestMemories,
    previewItems,
    setPreviewItems,
    previewRequestController,
    feedCache,
    setError,
    handleRequestError,
  } = cache;

  const [previewHasMore, setPreviewHasMore] = useState(false);
  const [previewTotalItems, setPreviewTotalItems] = useState(0);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewLoadError, setPreviewLoadError] = useState<string>();
  const previewCursorRef = useRef<string | null>();
  const previewHasMoreRef = useRef(false);
  const previewRequestActive = useRef(false);
  const previewStatusRefreshActive = useRef(false);
  const previewContext = useRef('');
  const previewRequest = useRef<FeedContext>();
  const [feedStale, setFeedStale] = useState(false);
  const [loading, setLoading] = useState(true);
  const feedCacheKey = useCallback(
    (request: FeedContext) =>
      JSON.stringify([
        session.email,
        request.collectionId,
        request.albumId,
        request.mediaType,
        request.personId,
        request.personRevision,
        request.range,
      ]),
    [session.email],
  );
  const applyCachedFeed = useCallback(
    (cached: CachedFeed) => {
      const chunks = cached.loadedCursors
        .map((cursor) => cached.chunks.get(cursor))
        .filter((chunk): chunk is MemoryPreviewChunk => Boolean(chunk));
      const last = chunks[chunks.length - 1];
      if (cached.latest) setLatestMemories(cached.latest);
      setPreviewItems(chunks.flatMap((chunk) => chunk.items));
      previewCursorRef.current = last?.nextCursor;
      previewHasMoreRef.current = Boolean(last?.hasMore);
      setPreviewHasMore(Boolean(last?.hasMore));
      setPreviewTotalItems(chunks[0]?.totalItems ?? 0);
    },
    [setLatestMemories, setPreviewItems],
  );
  const loadMemoryFeeds = useCallback(
    async (collectionId: number, reset = true, preserveError = false) => {
      const request = previewRequest.current ?? {
        collectionId,
        albumId: selectedAlbumId,
        mediaType: mediaTypeFilter,
      };
      const context = feedCacheKey(request);
      const cursor = reset ? '' : (previewCursorRef.current ?? '');
      if (!reset && (!previewHasMoreRef.current || !cursor)) return;
      if (!reset && previewRequestActive.current) return;
      const cached = (reset && request.personId ? undefined : feedCache.current.get(context)) ?? {
        chunks: new Map<string, MemoryPreviewChunk>(),
        loadedCursors: [],
      };
      feedCache.current.set(context, cached);
      if (reset) {
        previewRequestController.current?.abort();
        previewRequestController.current = new AbortController();
        if (request.personId) setPreviewItems([]);
        if (cached.chunks.size) {
          applyCachedFeed(cached);
          setLoading(false);
        } else {
          setLoading(true);
        }
      }
      const controller = previewRequestController.current ?? new AbortController();
      previewRequestController.current = controller;
      previewRequestActive.current = true;
      setLoadingPreview(true);
      setPreviewLoadError(undefined);
      const read = (pageCursor: string) => {
        controller.signal.throwIfAborted();
        return api.listMemoryPreviews(
          session.accessToken,
          collectionId,
          {
            albumId: request.albumId,
            range: request.range,
            mediaType: request.mediaType,
            personId: request.personId,
            cursor: pageCursor || undefined,
            size: 36,
          },
          controller.signal,
        );
      };
      try {
        const [latest, { page: preview, replacement }] = await Promise.all([
          reset
            ? api.listLatestMemories(
                session.accessToken,
                collectionId,
                request.albumId,
                controller.signal,
                request.range,
              )
            : Promise.resolve<Memory[] | undefined>(undefined),
          loadPreviewPage(read, cursor, request.personId ? cached : undefined),
        ]);
        if (controller.signal.aborted || previewContext.current !== context) return;
        if (latest) cached.latest = retainLatestPreviewUrls(cached.latest, latest);
        if (replacement) {
          cached.chunks = replacement.chunks;
          cached.loadedCursors = replacement.loadedCursors;
        } else {
          cached.chunks.set(cursor, retainChunkPreviewUrls(cached.chunks.get(cursor), preview));
          if (!cached.loadedCursors.includes(cursor)) cached.loadedCursors.push(cursor);
        }
        if (reset && cached.loadedCursors.length > 1) {
          const refreshedChunks = await Promise.all(
            cached.loadedCursors
              .filter((loadedCursor) => loadedCursor !== '')
              .map(async (loadedCursor) => ({
                cursor: loadedCursor,
                chunk: await read(loadedCursor),
              })),
          );
          if (controller.signal.aborted || previewContext.current !== context) return;
          refreshedChunks.forEach(({ cursor: refreshedCursor, chunk }) =>
            cached.chunks.set(
              refreshedCursor,
              retainChunkPreviewUrls(cached.chunks.get(refreshedCursor), chunk),
            ),
          );
        }
        applyCachedFeed(cached);
        setFeedStale(false);
        if (!preserveError) setError(undefined);
        return preview;
      } catch (reason) {
        if (
          controller.signal.aborted ||
          (reason instanceof DOMException && reason.name === 'AbortError')
        )
          return;
        if (isAccessFailure(reason)) {
          handleRequestError(reason, 'Не вдалося завантажити спогади.');
          return;
        }
        setFeedStale(true);
        if (reset && cached.chunks.size === 0)
          handleRequestError(reason, 'Не вдалося завантажити спогади.');
        else setPreviewLoadError('Показуємо збережені спогади. Не вдалося оновити дані.');
      } finally {
        if (previewRequestController.current === controller) {
          previewRequestController.current = undefined;
          previewRequestActive.current = false;
          setLoadingPreview(false);
          if (reset) setLoading(false);
        }
      }
    },
    [
      applyCachedFeed,
      feedCache,
      feedCacheKey,
      handleRequestError,
      mediaTypeFilter,
      previewRequestController,
      selectedAlbumId,
      setPreviewItems,
      session.accessToken,
      setError,
    ],
  );
  const loadMemories = useCallback(
    async (collectionId: number, preserveError = false) => {
      previewRequestController.current?.abort();
      const request = {
        collectionId,
        albumId: selectedAlbumId,
        mediaType: mediaTypeFilter,
        personId,
        personRevision,
        range,
      };
      previewContext.current = feedCacheKey(request);
      previewRequest.current = request;
      await loadMemoryFeeds(collectionId, true, preserveError);
    },
    [
      feedCacheKey,
      loadMemoryFeeds,
      mediaTypeFilter,
      previewRequestController,
      selectedAlbumId,
      personId,
      personRevision,
      range,
    ],
  );
  const loadNextPreviewChunk = useCallback(async () => {
    if (!selectedCollectionId) return undefined;
    return loadMemoryFeeds(selectedCollectionId, false, true);
  }, [loadMemoryFeeds, selectedCollectionId]);
  const replaceMemoryInFeeds = useCallback(
    (updated: Memory) => {
      feedCache.current.forEach((cached) => {
        if (cached.latest)
          cached.latest = cached.latest.map((memory) =>
            memory.id === updated.id ? retainPreviewUrl(memory, updated) : memory,
          );
        cached.chunks.forEach((chunk, cursor) =>
          cached.chunks.set(cursor, {
            ...chunk,
            items: chunk.items.map((item) =>
              item.memory.id === updated.id
                ? { ...item, memory: retainPreviewUrl(item.memory, updated) }
                : item,
            ),
          }),
        );
      });
      setLatestMemories((current) =>
        current.map((memory) =>
          memory.id === updated.id ? retainPreviewUrl(memory, updated) : memory,
        ),
      );
      setPreviewItems((current) =>
        current.map((item) =>
          item.memory.id === updated.id
            ? { ...item, memory: retainPreviewUrl(item.memory, updated) }
            : item,
        ),
      );
    },
    [feedCache, setLatestMemories, setPreviewItems],
  );
  const removeMemoriesFromFeeds = useCallback(
    (ids: ReadonlySet<number>, resetPagination = false) => {
      feedCache.current.forEach((cached) => {
        if (cached.latest) cached.latest = cached.latest.filter((memory) => !ids.has(memory.id));
        // Reusing later cursors after a bulk move would refetch every old page and overlap results.
        if (resetPagination) cached.loadedCursors = cached.loadedCursors.slice(0, 1);
        cached.chunks.forEach((chunk, cursor) => {
          if (resetPagination && cursor !== '') {
            cached.chunks.delete(cursor);
            return;
          }
          const items = chunk.items.filter((item) => !ids.has(item.memory.id));
          cached.chunks.set(cursor, {
            ...chunk,
            items,
            totalItems: Math.max(0, chunk.totalItems - (chunk.items.length - items.length)),
          });
        });
      });
      setLatestMemories((current) => current.filter((memory) => !ids.has(memory.id)));
      setPreviewItems((current) => current.filter((item) => !ids.has(item.memory.id)));
    },
    [feedCache, setLatestMemories, setPreviewItems],
  );
  useEffect(() => {
    previewRequestController.current?.abort();
    setLatestMemories([]);
    setPreviewItems([]);
    previewCursorRef.current = undefined;
    previewHasMoreRef.current = false;
    setPreviewHasMore(false);
    setPreviewTotalItems(0);
    setPreviewLoadError(undefined);
  }, [
    previewRequestController,
    selectedCollectionId,
    setLatestMemories,
    setPreviewItems,
    personId,
    personRevision,
    range,
  ]);
  useEffect(() => {
    if (selectedCollectionId) void loadMemories(selectedCollectionId);
  }, [loadMemories, selectedCollectionId]);
  const hasPendingPreviews = [...latestMemories, ...previewItems.map((item) => item.memory)].some(
    (memory) =>
      memory.assets.some(
        (asset) =>
          asset.status === 'READY' &&
          (asset.previewStatus === 'PENDING' || asset.previewStatus === 'PROCESSING'),
      ),
  );
  useEffect(() => {
    if (!selectedCollectionId || !hasPendingPreviews) return;
    const refresh = window.setInterval(() => {
      if (previewStatusRefreshActive.current) return;
      previewStatusRefreshActive.current = true;
      void loadMemories(selectedCollectionId, true).finally(() => {
        previewStatusRefreshActive.current = false;
      });
    }, 4_000);
    return () => window.clearInterval(refresh);
  }, [hasPendingPreviews, loadMemories, selectedCollectionId]);
  return {
    loading,
    previewHasMore,
    previewTotalItems,
    loadingPreview,
    previewLoadError,
    feedStale,
    loadMemories,
    loadNextPreviewChunk,
    replaceMemoryInFeeds,
    removeMemoriesFromFeeds,
  };
}
