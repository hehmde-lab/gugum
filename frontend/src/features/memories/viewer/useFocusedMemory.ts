import { useEffect, useRef, useState } from 'react';
import { api, Asset, Collection, DateRange, Memory, Session } from '../../../api';
import { BrowseCache, isAccessFailure } from '../useBrowseCache';
import { previewAsset, browseUrl, previewUrlIsStillValid } from '../previews';
import { MediaTypeFilter } from '../../../shared/navigation';

function mergeFocusedMemoryDetail(memory: Memory, detail: Memory): Memory {
  const previewByAssetId = new Map(memory.assets.map((asset) => [asset.id, asset]));
  return {
    ...detail,
    assets: detail.assets.map((detailAsset) => {
      const existingAsset = previewByAssetId.get(detailAsset.id);
      return existingAsset?.previewUrl
        ? {
            ...detailAsset,
            previewUrl: existingAsset.previewUrl,
            previewUrlExpiresAt: existingAsset.previewUrlExpiresAt,
          }
        : detailAsset;
    }),
  };
}

function permitsOriginalMediaPrefetch() {
  const connection = (
    navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
  ).connection;
  return (
    !connection?.saveData &&
    connection?.effectiveType !== 'slow-2g' &&
    connection?.effectiveType !== '2g'
  );
}
export function useFocusedMemory(
  session: Session,
  selected: Collection | undefined,
  selectedAlbumId: number | undefined,
  mediaTypeFilter: MediaTypeFilter,
  { handleRequestError, accessRevision }: BrowseCache,
  personId?: string,
  range?: DateRange,
) {
  const [memoryToView, setMemoryToView] = useState<{ memory: Memory; assetId?: string }>();
  const [viewerAlbumMemoryIds, setViewerAlbumMemoryIds] = useState<number[]>();
  const focusedMemoryRequest = useRef<AbortController>();
  const focusedMemoryPrefetchRequest = useRef<AbortController>();
  const focusedMemoryPrefetchImage = useRef<HTMLImageElement>();
  const focusedPreviewPreloads = useRef<HTMLImageElement[]>([]);
  const prefetchedFocusedMemories = useRef(new Map<string, Memory>());
  const viewerAlbumMemoryIdsCache = useRef(new Map<string, number[]>());
  const viewerAlbumMemoryIdsRequest = useRef<AbortController>();
  const refreshedFocusedAssets = useRef(new Set<string>());
  const cancelFocusedPrefetches = () => {
    focusedMemoryPrefetchRequest.current?.abort();
    focusedMemoryPrefetchRequest.current = undefined;
    if (focusedMemoryPrefetchImage.current) focusedMemoryPrefetchImage.current.src = '';
    focusedMemoryPrefetchImage.current = undefined;
    focusedPreviewPreloads.current.forEach((image) => {
      image.src = '';
    });
    focusedPreviewPreloads.current = [];
  };
  useEffect(() => {
    viewerAlbumMemoryIdsCache.current.clear();
    setMemoryToView(undefined);
  }, [accessRevision, selected?.id]);
  const viewing = Boolean(memoryToView);
  const collectionId = selected?.id;
  useEffect(() => {
    viewerAlbumMemoryIdsRequest.current?.abort();
    if (!viewing || !collectionId || personId) {
      setViewerAlbumMemoryIds(undefined);
      return;
    }
    const key = JSON.stringify([collectionId, selectedAlbumId, range]);
    const cached = viewerAlbumMemoryIdsCache.current.get(key);
    if (cached) {
      setViewerAlbumMemoryIds(cached);
      return;
    }
    setViewerAlbumMemoryIds(undefined);
    const request = new AbortController();
    viewerAlbumMemoryIdsRequest.current = request;
    void api
      .listAlbumMemorySelection(
        session.accessToken,
        collectionId,
        selectedAlbumId,
        request.signal,
        range,
      )
      .then((memoryIds) => {
        if (request.signal.aborted) return;
        viewerAlbumMemoryIdsCache.current.set(key, memoryIds);
        setViewerAlbumMemoryIds(memoryIds);
      })
      .catch((reason: unknown) => {
        if (!request.signal.aborted && isAccessFailure(reason))
          handleRequestError(reason, 'Доступ до колекції відкликано.');
      })
      .finally(() => {
        if (viewerAlbumMemoryIdsRequest.current === request)
          viewerAlbumMemoryIdsRequest.current = undefined;
      });
    return () => request.abort();
  }, [
    viewing,
    personId,
    collectionId,
    selectedAlbumId,
    session.accessToken,
    handleRequestError,
    range,
  ]);
  useEffect(
    () => () => {
      focusedMemoryRequest.current?.abort();
      cancelFocusedPrefetches();
      prefetchedFocusedMemories.current.clear();
    },
    [selected?.id, selectedAlbumId, mediaTypeFilter, personId, accessRevision, range],
  );
  const openMemoryViewer = (memory: Memory, asset?: Asset) => {
    if (!selected) return;
    focusedMemoryRequest.current?.abort();
    const cacheKey = asset ? `${memory.id}:${asset.id}` : undefined;
    const prefetched = cacheKey ? prefetchedFocusedMemories.current.get(cacheKey) : undefined;
    if (
      prefetched?.assets.some(
        (candidate) =>
          candidate.id === asset?.id &&
          candidate.viewUrl &&
          previewUrlIsStillValid(candidate.viewUrlExpiresAt),
      )
    ) {
      cancelFocusedPrefetches();
      setMemoryToView({ memory: mergeFocusedMemoryDetail(memory, prefetched), assetId: asset?.id });
      return;
    }
    cancelFocusedPrefetches();
    const request = new AbortController();
    focusedMemoryRequest.current = request;
    void api
      .getMemory(session.accessToken, selected.id, memory.id, asset?.id, request.signal)
      .then((detail) => {
        if (request.signal.aborted) return;
        setMemoryToView({
          memory: mergeFocusedMemoryDetail(memory, detail),
          assetId: asset?.id,
        });
      })
      .catch((reason: unknown) => {
        if (
          request.signal.aborted ||
          (reason instanceof DOMException && reason.name === 'AbortError')
        )
          return;
        handleRequestError(reason, 'Не вдалося відкрити спогад. Спробуйте ще раз.');
      })
      .finally(() => {
        if (focusedMemoryRequest.current === request) focusedMemoryRequest.current = undefined;
      });
  };
  const prefetchFocusedNeighbors = (memory: Memory, memories: Memory[]) => {
    const currentIndex = memories.findIndex(
      (candidate) =>
        candidate.id === memory.id &&
        (!personId || candidate.assets[0]?.id === memoryToView?.assetId),
    );
    if (currentIndex < 0) return;
    cancelFocusedPrefetches();
    prefetchedFocusedMemories.current.clear();
    const upcoming = memories.slice(currentIndex + 1, currentIndex + 3);
    focusedPreviewPreloads.current = upcoming
      .map((candidate) => browseUrl(previewAsset(candidate)))
      .filter((url): url is string => Boolean(url))
      .map((url) => {
        const image = new Image();
        image.decoding = 'async';
        image.setAttribute('fetchpriority', 'low');
        image.src = url;
        return image;
      });
    if (!selected || !permitsOriginalMediaPrefetch()) return;
    const nextImage = upcoming
      .map((candidate) => ({ memory: candidate, asset: previewAsset(candidate) }))
      .find((candidate): candidate is { memory: Memory; asset: Asset } =>
        Boolean(candidate.asset?.contentType.startsWith('image/')),
      );
    if (!nextImage) return;
    const request = new AbortController();
    focusedMemoryPrefetchRequest.current = request;
    void api
      .getMemory(
        session.accessToken,
        selected.id,
        nextImage.memory.id,
        nextImage.asset.id,
        request.signal,
      )
      .then((detail) => {
        if (request.signal.aborted) return;
        const prefetchedAsset = detail.assets.find(
          (candidate) => candidate.id === nextImage.asset.id,
        );
        if (!prefetchedAsset?.viewUrl) return;
        prefetchedFocusedMemories.current.set(
          `${nextImage.memory.id}:${nextImage.asset.id}`,
          detail,
        );
        const image = new Image();
        image.decoding = 'async';
        image.setAttribute('fetchpriority', 'low');
        image.src = prefetchedAsset.viewUrl;
        focusedMemoryPrefetchImage.current = image;
      })
      .catch((reason: unknown) => {
        if (!request.signal.aborted && isAccessFailure(reason))
          handleRequestError(reason, 'Доступ до колекції відкликано.');
      })
      .finally(() => {
        if (focusedMemoryPrefetchRequest.current === request)
          focusedMemoryPrefetchRequest.current = undefined;
      });
  };
  const refreshFocusedAsset = (memory: Memory, asset: Asset) => {
    const key = `${memory.id}:${asset.id}`;
    if (refreshedFocusedAssets.current.has(key)) return;
    refreshedFocusedAssets.current.add(key);
    openMemoryViewer(memory, asset);
  };

  function closeViewer() {
    focusedMemoryRequest.current?.abort();
    cancelFocusedPrefetches();
    prefetchedFocusedMemories.current.clear();
    setMemoryToView(undefined);
  }
  function updateViewedMemory(updated: Memory) {
    setMemoryToView((current) =>
      current?.memory.id === updated.id ? { ...current, memory: updated } : current,
    );
  }
  return {
    memoryToView,
    viewerAlbumMemoryIds,
    clearAlbumPositions: () => viewerAlbumMemoryIdsCache.current.clear(),
    closeViewer,
    openMemoryViewer,
    prefetchFocusedNeighbors,
    refreshFocusedAsset,
    updateViewedMemory,
  };
}
