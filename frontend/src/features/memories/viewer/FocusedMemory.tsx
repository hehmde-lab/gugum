import { api, Album, Memory } from '../../../api';
import { MemoryView } from '../../../shared/navigation';
import { DialogProps } from '../dialogs';
import { BrowseCache } from '../useBrowseCache';
import { useMemoryFeed } from '../feed/useMemoryFeed';
import { Selection } from '../feed/useSelection';
import { previewAsset } from '../previews';
import { useFocusedMemory } from './useFocusedMemory';
import type { People } from '../people/usePeople';
import { MemoryViewer } from './MemoryViewer';

function personMemory(memory: Memory, assetId?: string | null): Memory {
  // Filtering to one matching asset must not give it a different attachment's dates.
  const single = memory.assets.length === 1;
  return {
    ...memory,
    capturedAt: single ? memory.capturedAt : null,
    fileModifiedAt: single ? memory.fileModifiedAt : null,
    assets: memory.assets.filter((asset) => asset.id === assetId),
  };
}

export function FocusedMemory({
  viewer,
  people,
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
  people: People;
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
      if (people.active && nextChunk.items.length) {
        const { memory, assetId } = nextChunk.items[0];
        openMemoryViewer(
          memory,
          memory.assets.find((a) => a.id === assetId),
        );
        return;
      }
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
  const memories =
    memoryView === 'LATEST'
      ? latestMemories
      : people.active
        ? cache.previewItems.map(({ memory, assetId }) => personMemory(memory, assetId))
        : allMemories;
  const current = people.active
    ? memories.findIndex((m) => m.assets[0]?.id === memoryToView.assetId) + 1
    : (viewerAlbumMemoryIds?.indexOf(memoryToView.memory.id) ?? -1) + 1;
  const total = people.active ? feed.previewTotalItems : viewerAlbumMemoryIds?.length;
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
      people={people}
      memory={
        people.active
          ? personMemory(memoryToView.memory, memoryToView.assetId)
          : memoryToView.memory
      }
      memories={memories}
      sourceAlbum={sourceAlbum}
      albumName={memoryToView.memory.albumIds
        .filter((id) => id !== selectedAlbumId)
        .map((id) => albumNames.get(id))
        .filter(Boolean)
        .join(', ')}
      position={total && current > 0 ? { current, total } : undefined}
      selectedAssetId={memoryToView.assetId}
      canEdit={Boolean(selected?.canContribute)}
      canDelete={Boolean(selected?.canContribute) && !people.active}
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
