import { useState, useEffect } from 'react';
import { api, Memory, Asset } from '../../../api';
import { Navigation } from '../useCollectionNavigation';
import { BrowseCache } from '../useBrowseCache';
import { useAlbums } from '../albums/useAlbums';
import { DialogProps } from '../dialogs';
export function useSelection(
  { selected, selectedAlbumId, selectedCollectionId }: Navigation,
  { previewItems }: BrowseCache,
  { albums, loadAlbums }: ReturnType<typeof useAlbums>,
  { session, setError, setActiveDialog, handleRequestError }: DialogProps,
) {
  const [bulkAlbumTargetId, setBulkAlbumTargetId] = useState(0);
  const [bulkAlbumOperation, setBulkAlbumOperation] = useState<'ADD' | 'MOVE'>('ADD');
  const [selectedMemoryIds, setSelectedMemoryIds] = useState<Set<number>>(new Set());
  useEffect(() => {
    setSelectedMemoryIds(new Set());
  }, [selectedCollectionId]);
  const selectedDownloadCount = new Set(
    previewItems
      .filter(
        (item) =>
          selectedMemoryIds.has(item.memory.id) &&
          item.memory.assets.some((asset) => asset.status === 'READY'),
      )
      .map((item) => item.memory.id),
  ).size;
  function toggleMemorySelection(memoryId: number) {
    setSelectedMemoryIds((current) => {
      const next = new Set(current);
      if (next.has(memoryId)) next.delete(memoryId);
      else next.add(memoryId);
      return next;
    });
  }
  async function selectCurrentAlbumMemories() {
    if (!selected || selectedAlbumId === undefined) return;
    try {
      setSelectedMemoryIds(
        new Set(
          await api.listAlbumMemorySelection(session.accessToken, selected.id, selectedAlbumId),
        ),
      );
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося вибрати спогади з цього альбому.');
    }
  }
  function requestSelectedMemoriesDeletion() {
    if (selectedMemoryIds.size > 0) setActiveDialog('DELETE_MEMORIES');
  }
  async function requestBulkAlbumMembership() {
    if (selectedMemoryIds.size === 0) return;
    if (selected) await loadAlbums(selected.id);
    const firstNamedAlbum = albums.find((album) => !album.noAlbum);
    setBulkAlbumTargetId(firstNamedAlbum?.id ?? 0);
    setBulkAlbumOperation(firstNamedAlbum ? 'ADD' : 'MOVE');
    setError(undefined);
    setActiveDialog('BULK_ALBUM_MEMBERSHIP');
  }
  function downloadSelectedMemories() {
    if (!selected || selectedDownloadCount === 0) return;
    void api
      .downloadArchive(session.accessToken, selected.id, [...selectedMemoryIds])
      .catch((reason) => handleRequestError(reason, 'Не вдалося завантажити вибрані спогади.'));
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
    setSelectedMemoryIds,
    selectedDownloadCount,
    toggleMemorySelection,
    selectCurrentAlbumMemories,
    requestSelectedMemoriesDeletion,
    requestBulkAlbumMembership,
    downloadSelectedMemories,
    downloadMemoryAsset,
  };
}
export type Selection = ReturnType<typeof useSelection>;
