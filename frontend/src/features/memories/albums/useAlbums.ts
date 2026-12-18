import { useCallback, useEffect, useRef, useState } from 'react';
import { api, Album, AlbumSummaryPage, Session } from '../../../api';
import { desktopAlbumsPerPage, BrowseCache, isAccessFailure } from '../useBrowseCache';
import { retainAlbumPreviewUrls } from '../previews';
import { useIsMobile } from '../../../shared/useIsMobile';

export function useAlbums(
  cache: BrowseCache,
  session: Session,
  selectedCollectionId: number | undefined,
  albumPage: number,
) {
  const {
    albumSummaryPage,
    setAlbumSummaryPage,
    setMobileAlbumItems,
    mobileAlbumRequestController,
    desktopAlbumSummaryCache,
    desktopAlbumSummaryRequests,
    albumSummaryRequestController,
    setError,
    handleRequestError,
  } = cache;

  const [albums, setAlbums] = useState<Album[]>([]);
  const { accessRevision } = cache;
  useEffect(() => setAlbums([]), [accessRevision]);
  const [mobileAlbumHasMore, setMobileAlbumHasMore] = useState(false);
  const [loadingMobileAlbums, setLoadingMobileAlbums] = useState(false);
  const [mobileAlbumLoadError, setMobileAlbumLoadError] = useState<string>();
  const mobileAlbumNextPage = useRef(0);
  const mobileAlbumHasMoreRef = useRef(false);
  const mobileAlbumRequestActive = useRef(false);
  const mobileAlbumCollection = useRef<number>();
  const [albumSummariesStale, setAlbumSummariesStale] = useState(false);
  const isMobile = useIsMobile();
  const adjustAlbumCounts = useCallback(
    (changes: Map<number, number>) => {
      const updatePage = (page: AlbumSummaryPage): AlbumSummaryPage => ({
        ...page,
        items: page.items.map((album) => ({
          ...album,
          activeMemoryCount: Math.max(0, album.activeMemoryCount + (changes.get(album.id) ?? 0)),
        })),
      });
      desktopAlbumSummaryCache.current.forEach((page, key) =>
        desktopAlbumSummaryCache.current.set(key, updatePage(page)),
      );
      setAlbumSummaryPage(updatePage);
      setMobileAlbumItems((current) =>
        current.map((album) => ({
          ...album,
          activeMemoryCount: Math.max(0, album.activeMemoryCount + (changes.get(album.id) ?? 0)),
        })),
      );
    },
    [desktopAlbumSummaryCache, setAlbumSummaryPage, setMobileAlbumItems],
  );
  function updateAlbumName(albumId: number, name?: string) {
    setAlbums((items) =>
      name
        ? items.map((album) => (album.id === albumId ? { ...album, name } : album))
        : items.filter((album) => album.id !== albumId),
    );
  }
  const loadAlbums = useCallback(
    async (collectionId: number, signal?: AbortSignal) => {
      const next = await api.listAlbums(session.accessToken, collectionId, signal);
      if (!signal?.aborted) setAlbums(next);
      return next;
    },
    [session.accessToken],
  );
  const loadMobileAlbumChunk = useCallback(
    async (collectionId: number, reset = false) => {
      if (!reset && (mobileAlbumRequestActive.current || !mobileAlbumHasMoreRef.current)) return;
      const page = reset ? 0 : mobileAlbumNextPage.current;
      const key = `${session.email}:${collectionId}:${page}`;
      const cached = desktopAlbumSummaryCache.current.get(key);
      if (cached) {
        setMobileAlbumItems((current) => (reset ? cached.items : [...current, ...cached.items]));
        mobileAlbumNextPage.current = page + 1;
        mobileAlbumHasMoreRef.current = cached.hasMore;
        setMobileAlbumHasMore(cached.hasMore);
        if (reset) setAlbumSummaryPage(cached);
      }
      if (reset) mobileAlbumRequestController.current?.abort();
      const controller = new AbortController();
      mobileAlbumRequestController.current = controller;
      mobileAlbumRequestActive.current = true;
      setLoadingMobileAlbums(true);
      setMobileAlbumLoadError(undefined);
      try {
        const next = await api.listAlbumSummaries(
          session.accessToken,
          collectionId,
          page,
          controller.signal,
        );
        if (controller.signal.aborted || mobileAlbumCollection.current !== collectionId) return;
        const merged = retainAlbumPreviewUrls(desktopAlbumSummaryCache.current.get(key), next);
        desktopAlbumSummaryCache.current.set(key, merged);
        setMobileAlbumItems((current) =>
          reset
            ? merged.items
            : [...current.slice(0, page * desktopAlbumsPerPage), ...merged.items],
        );
        setAlbumSummariesStale(false);
        mobileAlbumNextPage.current = page + 1;
        mobileAlbumHasMoreRef.current = merged.hasMore;
        setMobileAlbumHasMore(merged.hasMore);
        if (reset) setAlbumSummaryPage(merged);
      } catch (reason) {
        if (
          controller.signal.aborted ||
          (reason instanceof DOMException && reason.name === 'AbortError')
        )
          return;
        if (isAccessFailure(reason)) {
          handleRequestError(reason, 'Не вдалося завантажити альбоми.');
          return;
        }
        setAlbumSummariesStale(true);
        if (!cached) handleRequestError(reason, 'Не вдалося завантажити наступні альбоми.');
        setMobileAlbumLoadError(
          reason instanceof Error ? reason.message : 'Не вдалося завантажити наступні альбоми.',
        );
      } finally {
        if (mobileAlbumRequestController.current === controller) {
          mobileAlbumRequestActive.current = false;
          setLoadingMobileAlbums(false);
        }
      }
    },
    [
      desktopAlbumSummaryCache,
      handleRequestError,
      mobileAlbumRequestController,
      session.accessToken,
      session.email,
      setAlbumSummaryPage,
      setMobileAlbumItems,
    ],
  );
  const fetchDesktopAlbumPage = useCallback(
    (collectionId: number, page: number, forceRefresh = false, signal?: AbortSignal) => {
      const key = `${session.email}:${collectionId}:${page}`;
      const cached = desktopAlbumSummaryCache.current.get(key);
      if (cached && !forceRefresh) return Promise.resolve(cached);
      const pending = desktopAlbumSummaryRequests.current.get(key);
      if (pending) return pending;
      const request = api
        .listAlbumSummaries(session.accessToken, collectionId, page, signal)
        .then((result) => {
          const merged = retainAlbumPreviewUrls(desktopAlbumSummaryCache.current.get(key), result);
          // A denial can invalidate the cache while another page is still prefetching.
          if (desktopAlbumSummaryRequests.current.get(key) === request)
            desktopAlbumSummaryCache.current.set(key, merged);
          return merged;
        })
        .finally(() => {
          if (desktopAlbumSummaryRequests.current.get(key) === request)
            desktopAlbumSummaryRequests.current.delete(key);
        });
      desktopAlbumSummaryRequests.current.set(key, request);
      return request;
    },
    [desktopAlbumSummaryCache, desktopAlbumSummaryRequests, session.accessToken, session.email],
  );
  const loadAlbumSummaries = useCallback(
    async (collectionId: number, page: number, preserveError = false) => {
      if (isMobile) {
        mobileAlbumCollection.current = collectionId;
        mobileAlbumNextPage.current = 0;
        mobileAlbumHasMoreRef.current = false;
        setMobileAlbumItems([]);
        setMobileAlbumHasMore(false);
        await loadMobileAlbumChunk(collectionId, true);
        return;
      }
      try {
        albumSummaryRequestController.current?.abort();
        const controller = new AbortController();
        albumSummaryRequestController.current = controller;
        const next = await fetchDesktopAlbumPage(
          collectionId,
          page,
          preserveError,
          controller.signal,
        );
        if (controller.signal.aborted || selectedCollectionId !== collectionId) return;
        setAlbumSummaryPage(next);
        setAlbumSummariesStale(false);
        if (!preserveError) setError(undefined);
      } catch (reason) {
        if (reason instanceof DOMException && reason.name === 'AbortError') return;
        if (isAccessFailure(reason)) {
          handleRequestError(reason, 'Не вдалося завантажити альбоми.');
          return;
        }
        setAlbumSummariesStale(true);
        if (!desktopAlbumSummaryCache.current.has(`${session.email}:${collectionId}:${page}`))
          handleRequestError(reason, 'Не вдалося завантажити альбоми.');
      }
    },
    [
      session.email,
      albumSummaryRequestController,
      desktopAlbumSummaryCache,
      fetchDesktopAlbumPage,
      handleRequestError,
      isMobile,
      loadMobileAlbumChunk,
      selectedCollectionId,
      setAlbumSummaryPage,
      setError,
      setMobileAlbumItems,
    ],
  );
  useEffect(() => {
    albumSummaryRequestController.current?.abort();
    mobileAlbumRequestController.current?.abort();
    setAlbums([]);
    mobileAlbumRequestActive.current = false;
    setAlbumSummaryPage({
      items: [],
      page: 0,
      size: desktopAlbumsPerPage,
      totalItems: 0,
      hasMore: false,
    });
    mobileAlbumCollection.current = selectedCollectionId;
    mobileAlbumNextPage.current = 0;
    mobileAlbumHasMoreRef.current = false;
    setMobileAlbumItems([]);
    setMobileAlbumHasMore(false);
    setLoadingMobileAlbums(false);
    setMobileAlbumLoadError(undefined);
  }, [
    albumSummaryRequestController,
    mobileAlbumRequestController,
    selectedCollectionId,
    setAlbumSummaryPage,
    setMobileAlbumItems,
  ]);
  useEffect(() => {
    if (selectedCollectionId && !isMobile) void loadAlbumSummaries(selectedCollectionId, albumPage);
  }, [albumPage, isMobile, loadAlbumSummaries, selectedCollectionId]);
  useEffect(() => {
    if (!selectedCollectionId || isMobile || !albumSummaryPage.hasMore) return;
    const frame = requestAnimationFrame(() => {
      void fetchDesktopAlbumPage(selectedCollectionId, albumPage + 1).catch(() => undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, [albumPage, albumSummaryPage.hasMore, fetchDesktopAlbumPage, isMobile, selectedCollectionId]);
  useEffect(() => {
    if (!selectedCollectionId || !isMobile) return;
    mobileAlbumCollection.current = selectedCollectionId;
    mobileAlbumNextPage.current = 0;
    mobileAlbumHasMoreRef.current = false;
    setMobileAlbumItems([]);
    setMobileAlbumHasMore(false);
    setMobileAlbumLoadError(undefined);
    void loadMobileAlbumChunk(selectedCollectionId, true);
  }, [isMobile, loadMobileAlbumChunk, selectedCollectionId, setMobileAlbumItems]);
  return {
    albums,
    updateAlbumName,
    loadAlbums,
    isMobile,
    mobileAlbumHasMore,
    loadingMobileAlbums,
    mobileAlbumLoadError,
    albumSummariesStale,
    loadMobileAlbumChunk,
    loadAlbumSummaries,
    adjustAlbumCounts,
  };
}
