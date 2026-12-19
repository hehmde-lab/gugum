import { useState, useEffect, useRef, useCallback } from 'react';
import { api, ApiError, Memory, Asset } from '../../../api';
import { Navigation } from '../useCollectionNavigation';
import { BrowseCache } from '../useBrowseCache';
import { useAlbums } from '../albums/useAlbums';
import { DialogProps } from '../dialogs';
export function useSelection(
  {
    selected,
    selectedAlbumId,
    selectedCollectionId,
    memoryView,
    mediaTypeFilter,
    people,
    range,
  }: Navigation,
  { previewItems, error }: BrowseCache,
  { loadAlbums }: ReturnType<typeof useAlbums>,
  { session, setError, setActiveDialog, handleRequestError }: DialogProps,
) {
  const [bulkAlbumTargetId, setBulkAlbumTargetId] = useState(0);
  const [bulkAlbumOperation, setBulkAlbumOperation] = useState<'ADD' | 'MOVE'>('ADD');
  const [selectedMemoryIds, setSelectedMemoryIds] = useState<Set<number>>(new Set());
  const pending = useRef<AbortController>();
  const selectedAssets = useRef(new Map<number, string>());
  const clearSelection = useCallback(() => {
    pending.current?.abort();
    selectedAssets.current.clear();
    setSelectedMemoryIds(new Set());
  }, []);
  useEffect(() => {
    clearSelection();
    return () => pending.current?.abort();
  }, [
    clearSelection,
    selectedCollectionId,
    selectedAlbumId,
    mediaTypeFilter,
    memoryView,
    people.active?.id,
    range,
  ]);
  useEffect(() => {
    if (error && !previewItems.length) clearSelection();
  }, [clearSelection, error, previewItems.length]);
  const unshown = new Set(selectedMemoryIds);
  let hasReadyFile = false;
  for (const { memory } of previewItems) {
    if (!selectedMemoryIds.has(memory.id)) continue;
    unshown.delete(memory.id);
    if (memory.assets.some((asset) => asset.status === 'READY')) hasReadyFile = true;
  }
  // Whole-album selection includes memories outside the current page or filter.
  const hasUnshownMemories = unshown.size > 0;
  const canDownloadSelection = hasReadyFile || hasUnshownMemories;
  function toggleMemorySelection(memoryId: number, asset?: Asset) {
    pending.current?.abort();
    if (asset && !selectedMemoryIds.has(memoryId)) selectedAssets.current.set(memoryId, asset.id);
    else selectedAssets.current.delete(memoryId);
    setSelectedMemoryIds((current) => {
      const next = new Set(current);
      if (next.has(memoryId)) next.delete(memoryId);
      else next.add(memoryId);
      return next;
    });
  }
  async function selectCurrentAlbumMemories() {
    if (!selected || selectedAlbumId === undefined) return;
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    try {
      const ids = await api.listAlbumMemorySelection(
        session.accessToken,
        selected.id,
        selectedAlbumId,
        request.signal,
        range,
      );
      if (!request.signal.aborted) setSelectedMemoryIds(new Set(ids));
    } catch (reason) {
      if (!request.signal.aborted)
        handleRequestError(reason, 'Не вдалося вибрати спогади з цього альбому.');
    }
  }
  function requestSelectedMemoriesDeletion() {
    if (!selected?.canContribute || !selectedMemoryIds.size) return;
    pending.current?.abort();
    setActiveDialog('DELETE_MEMORIES');
  }
  async function requestBulkAlbumMembership() {
    if (!selected?.canContribute || selectedMemoryIds.size === 0) return;
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    try {
      const fresh = await loadAlbums(selected.id, request.signal);
      if (request.signal.aborted) return;
      const firstNamedAlbum = fresh.find((album) => !album.noAlbum);
      setBulkAlbumTargetId(firstNamedAlbum?.id ?? 0);
      setBulkAlbumOperation(firstNamedAlbum ? 'ADD' : 'MOVE');
      setError(undefined);
      setActiveDialog('BULK_ALBUM_MEMBERSHIP');
    } catch (reason) {
      if (!request.signal.aborted) handleRequestError(reason, 'Не вдалося завантажити альбоми.');
    }
  }
  function downloadSelectedMemories() {
    if (!selected || !canDownloadSelection) return;
    void api
      .downloadArchive(session.accessToken, selected.id, [...selectedMemoryIds])
      .catch((reason) => {
        if (reason instanceof ApiError && reason.status === 409) {
          setError('У вибраних спогадах немає файлів для завантаження.');
          return;
        }
        handleRequestError(reason, 'Не вдалося завантажити вибрані спогади.');
      });
  }
  function downloadMemoryAsset(memory: Memory, asset: Asset) {
    if (!selected || asset.status !== 'READY') return;
    void api
      .downloadUrl(session.accessToken, selected.id, memory.id, asset.id)
      .then(({ downloadUrl }) => {
        const link = document.createElement('a');
        link.href = downloadUrl;
        link.download = asset.filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
      })
      .catch((reason) =>
        handleRequestError(reason, 'Не вдалося підготувати файл до завантаження.'),
      );
  }
  return {
    bulkAlbumTargetId,
    setBulkAlbumTargetId,
    bulkAlbumOperation,
    setBulkAlbumOperation,
    selectedMemoryIds,
    clearSelection,
    getSelectedAssetId: (id: number) => selectedAssets.current.get(id),
    setSelectedMemoryIds,
    canDownloadSelection,
    hasUnshownMemories,
    toggleMemorySelection,
    selectCurrentAlbumMemories,
    requestSelectedMemoriesDeletion,
    requestBulkAlbumMembership,
    downloadSelectedMemories,
    downloadMemoryAsset,
  };
}
export type Selection = ReturnType<typeof useSelection>;
