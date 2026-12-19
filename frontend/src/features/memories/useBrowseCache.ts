import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlbumSummary,
  AlbumSummaryPage,
  ApiError,
  DateRange,
  Memory,
  MemoryPreviewChunk,
  MemoryPreviewItem,
} from '../../api';
import { MediaTypeFilter } from '../../shared/navigation';

export const desktopAlbumsPerPage = 4;
export type FeedContext = {
  range?: DateRange;
  collectionId: number;
  albumId?: number;
  mediaType: MediaTypeFilter;
  personId?: string;
  personRevision?: number;
};
export type CachedFeed = {
  latest?: Memory[];
  chunks: Map<string, MemoryPreviewChunk>;
  loadedCursors: string[];
};
export function isAccessFailure(reason: unknown) {
  return reason instanceof ApiError && (reason.sessionInvalid || reason.status === 403);
}

export function useBrowseCache(onUnauthorized: () => void) {
  const [latestMemories, setLatestMemories] = useState<Memory[]>([]);
  const [previewItems, setPreviewItems] = useState<MemoryPreviewItem[]>([]);
  const previewRequestController = useRef<AbortController>();
  const feedCache = useRef(new Map<string, CachedFeed>());
  const [albumSummaryPage, setAlbumSummaryPage] = useState<AlbumSummaryPage>({
    items: [],
    page: 0,
    size: desktopAlbumsPerPage,
    totalItems: 0,
    hasMore: false,
  });
  const [mobileAlbumItems, setMobileAlbumItems] = useState<AlbumSummary[]>([]);
  const mobileAlbumRequestController = useRef<AbortController>();
  const desktopAlbumSummaryCache = useRef(new Map<string, AlbumSummaryPage>());
  const desktopAlbumSummaryRequests = useRef(new Map<string, Promise<AlbumSummaryPage>>());
  const albumSummaryRequestController = useRef<AbortController>();
  const [accessRevision, setAccessRevision] = useState(0);
  const [error, setError] = useState<string>();
  const handleRequestError = useCallback(
    (reason: unknown, fallback: string) => {
      if (reason instanceof ApiError && reason.sessionInvalid) {
        onUnauthorized();
        return;
      }
      if (reason instanceof ApiError && reason.status === 403) {
        setAccessRevision((n) => n + 1);
        previewRequestController.current?.abort();
        albumSummaryRequestController.current?.abort();
        mobileAlbumRequestController.current?.abort();
        feedCache.current.clear();
        desktopAlbumSummaryCache.current.clear();
        desktopAlbumSummaryRequests.current.clear();
        setLatestMemories([]);
        setPreviewItems([]);
        setAlbumSummaryPage({
          items: [],
          page: 0,
          size: desktopAlbumsPerPage,
          totalItems: 0,
          hasMore: false,
        });
        setMobileAlbumItems([]);
      }
      setError(reason instanceof Error ? reason.message : fallback);
    },
    [onUnauthorized],
  );
  useEffect(
    () => () => {
      previewRequestController.current?.abort();
      albumSummaryRequestController.current?.abort();
      mobileAlbumRequestController.current?.abort();
      feedCache.current.clear();
      desktopAlbumSummaryCache.current.clear();
      desktopAlbumSummaryRequests.current.clear();
    },
    [],
  );
  function clearCaches() {
    feedCache.current.clear();
    desktopAlbumSummaryCache.current.clear();
  }
  return {
    error,
    accessRevision,
    setError,
    handleRequestError,
    clearCaches,
    latestMemories,
    setLatestMemories,
    previewItems,
    setPreviewItems,
    previewRequestController,
    feedCache,
    albumSummaryPage,
    setAlbumSummaryPage,
    mobileAlbumItems,
    setMobileAlbumItems,
    mobileAlbumRequestController,
    desktopAlbumSummaryCache,
    desktopAlbumSummaryRequests,
    albumSummaryRequestController,
  };
}
export type BrowseCache = ReturnType<typeof useBrowseCache>;
