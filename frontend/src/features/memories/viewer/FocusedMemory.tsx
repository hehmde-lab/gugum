import { api, Album, Memory } from '../../../api';
import { MemoryView } from '../../../shared/navigation';
import { DialogProps } from '../dialogs';
import { BrowseCache } from '../useBrowseCache';
import { useMemoryFeed } from '../feed/useMemoryFeed';
import { Selection } from '../feed/useSelection';
import { previewAsset } from '../previews';
import { useFocusedMemory } from './useFocusedMemory';
import { MemoryViewer } from './MemoryViewer';

export function FocusedMemory({
  viewer,
  albums,
  selectedAlbumId,
  memoryView,
  allMemories,
  cache,
  feed,
  selection,
  dialogProps,
  revalidateVisibleData,
  replaceMemoryInFeeds,
  requestMemoryDeletion,
}: {
  viewer: ReturnType<typeof useFocusedMemory>;
  albums: Album[];
  selectedAlbumId?: number;
  memoryView: MemoryView;
  allMemories: Memory[];
  cache: BrowseCache;
  feed: ReturnType<typeof useMemoryFeed>;
  selection: Selection;
  dialogProps: DialogProps;
  revalidateVisibleData: (id: number) => void;
  replaceMemoryInFeeds: (memory: Memory) => void;
  requestMemoryDeletion: (memory: Memory) => void;
}) {
  const {
    memoryToView,
    viewerAlbumMemoryIds,
    closeViewer,
    openMemoryViewer,
    prefetchFocusedNeighbors,
    refreshFocusedAsset,
  } = viewer;
  if (!memoryToView) return null;
  const { session, selected, handleRequestError } = dialogProps;
  const { downloadMemoryAsset } = selection;
  const { latestMemories } = cache;
  const { previewHasMore, loadNextPreviewChunk } = feed;

  async function openNextViewerMemory(currentMemory: Memory) {
    let nextChunk = await loadNextPreviewChunk();
    while (nextChunk) {
      const nextMemory = nextChunk.items
        .map((item) => item.memory)
        .find((memory) => memory.id !== currentMemory.id);
      if (nextMemory) {
        openMemoryViewer(nextMemory, previewAsset(nextMemory));
        return;
      }
      if (!nextChunk.hasMore) return;
      nextChunk = await loadNextPreviewChunk();
    }
  }
  async function updateMemoryDetails(
    memoryId: number,
    updatedTitle: string,
    updatedDescription: string,
  ) {
    if (!selected) return;
    try {
      const updated = await api.updateMemory(
        session.accessToken,
        selected.id,
        memoryId,
        updatedTitle,
        updatedDescription || undefined,
      );
      replaceMemoryInFeeds(updated);
      revalidateVisibleData(selected.id);
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося оновити спогад.');
      throw reason;
    }
  }
  const current = (viewerAlbumMemoryIds?.indexOf(memoryToView.memory.id) ?? -1) + 1;
  const memories = memoryView === 'LATEST' ? latestMemories : allMemories;
  const albumNames = new Map(
    [...albums, ...cache.mobileAlbumItems, ...cache.albumSummaryPage.items].map((album) => [
      album.id,
      album.name,
    ]),
  );
  const sourceAlbum =
    selectedAlbumId === undefined
      ? undefined
      : (albumNames.get(selectedAlbumId) ?? 'Вибраний альбом');
  return (
    <MemoryViewer
      memory={memoryToView.memory}
      memories={memories}
      sourceAlbum={sourceAlbum}
      albumName={memoryToView.memory.albumIds
        .filter((id) => id !== selectedAlbumId)
        .map((id) => albumNames.get(id))
        .filter(Boolean)
        .join(', ')}
      position={
        viewerAlbumMemoryIds && current > 0
          ? { current, total: viewerAlbumMemoryIds.length }
          : undefined
      }
      selectedAssetId={memoryToView.assetId}
      canEdit={Boolean(selected?.canContribute)}
      canDelete={Boolean(selected?.canContribute)}
      onClose={closeViewer}
      onSelectMemory={openMemoryViewer}
      onRequestNextMemory={
        memoryView === 'ALL' && previewHasMore ? openNextViewerMemory : undefined
      }
      onOriginalLoaded={(memory) => prefetchFocusedNeighbors(memory, memories)}
      onRefreshAsset={refreshFocusedAsset}
      onUpdate={(updatedTitle, updatedDescription) =>
        updateMemoryDetails(memoryToView.memory.id, updatedTitle, updatedDescription)
      }
      onDownload={downloadMemoryAsset}
      onDelete={() => {
        requestMemoryDeletion(memoryToView.memory);
        closeViewer();
      }}
    />
  );
}
