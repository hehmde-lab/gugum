import { Collection, Asset, Memory } from '../../../api';
import { Navigation } from '../useCollectionNavigation';
import { BrowseCache } from '../useBrowseCache';
import { useAlbums } from '../albums/useAlbums';
import { useMemoryFeed } from './useMemoryFeed';
import { Selection } from './useSelection';
import { MemoryList } from './MemoryList';
import { MemoryGrid } from './MemoryGrid';
import { FeedActions } from './FeedActions';
import { FeedTabs } from './FeedTabs';

function emptyMessage(filter: Navigation['mediaTypeFilter'], album?: number) {
  if (filter === 'IMAGE') return 'За цим фільтром фото немає.';
  if (filter === 'VIDEO') return 'За цим фільтром відео немає.';
  return album === undefined
    ? 'У колекції ще немає спогадів.'
    : 'У вибраному альбомі ще немає спогадів.';
}

export function MemoryFeed({
  selected,
  navigation,
  cache,
  feed,
  albumData,
  selection,
  onRefresh,
  openMemoryViewer,
  requestMemoryDeletion,
  onUpload,
  onOpenTrash,
}: {
  selected: Collection;
  navigation: Navigation;
  cache: BrowseCache;
  feed: ReturnType<typeof useMemoryFeed>;
  albumData: ReturnType<typeof useAlbums>;
  selection: Selection;
  onRefresh: () => void;
  openMemoryViewer: (memory: Memory, asset?: Asset) => void;
  requestMemoryDeletion: (memory: Memory) => void;
  onUpload: () => void;
  onOpenTrash: () => void;
}) {
  const { selectedAlbumId, selectedCollectionId, memoryView, mediaTypeFilter } = navigation;
  const person = navigation.people.active;
  const { latestMemories, previewItems, albumSummaryPage, mobileAlbumItems, error } = cache;
  const {
    loading,
    previewHasMore,
    previewTotalItems,
    loadingPreview,
    previewLoadError,
    feedStale,
    loadNextPreviewChunk,
  } = feed;
  const { albums, albumSummariesStale } = albumData;
  const { selectedMemoryIds, toggleMemorySelection, downloadMemoryAsset } = selection;
  const albumName =
    selectedAlbumId === undefined
      ? undefined
      : (albumSummaryPage.items.find((album) => album.id === selectedAlbumId)?.name ??
        mobileAlbumItems.find((album) => album.id === selectedAlbumId)?.name ??
        albums.find((album) => album.id === selectedAlbumId)?.name ??
        'Вибраний альбом');
  const latest = memoryView === 'LATEST';
  const count = latest ? latestMemories.length : previewTotalItems;
  const items = previewItems.map(({ memory, assetId }) => ({
    memory,
    asset: assetId ? memory.assets.find((asset) => asset.id === assetId) : undefined,
  }));
  const single =
    selectedMemoryIds.size === 1
      ? items.find(({ memory }) => selectedMemoryIds.has(memory.id))
      : undefined;
  const filtered = !latest && mediaTypeFilter !== 'ALL';
  function openSelected() {
    if (!single) return;
    const assetId = selection.getSelectedAssetId(single.memory.id);
    const item = items.find(
      ({ memory, asset }) => memory.id === single.memory.id && asset?.id === assetId,
    );
    openMemoryViewer(single.memory, item?.asset ?? single.asset);
  }
  const actions = {
    onOpen: openMemoryViewer,
    onDownload: downloadMemoryAsset,
    canDelete: selected.canContribute && !person,
    onDelete: requestMemoryDeletion,
  };

  return (
    <section
      className={latest ? 'memory-feed latest-memory-feed' : 'memory-feed'}
      aria-label={`Спогади в колекції ${selected.name}`}
    >
      <FeedTabs
        navigation={navigation}
        albumName={albumName}
        count={loading || (error && !items.length) ? undefined : count}
        canContribute={selected.canContribute}
        onSelectAll={
          !person && selectedAlbumId !== undefined && !selectedMemoryIds.size
            ? selection.selectCurrentAlbumMemories
            : undefined
        }
        onRefresh={onRefresh}
        onOpenTrash={onOpenTrash}
        onUpload={onUpload}
        refreshing={loadingPreview}
      />
      {!latest && !person && (
        <FeedActions
          selection={selection}
          canContribute={selected.canContribute}
          album={albumName}
          filtered={filtered}
          onOpen={single ? openSelected : undefined}
        />
      )}
      {filtered && !loadingPreview && !previewHasMore && selection.hasUnshownMemories && (
        <p className="muted" role="status">
          Вибрано також спогади, яких не видно за цим фільтром.
        </p>
      )}
      <div
        id="memory-results"
        role="tabpanel"
        aria-label={latest ? 'Останні' : (albumName ?? 'Усі спогади')}
      >
        {(feedStale || albumSummariesStale) && (
          <p className="feed-stale" role="status">
            Дані не вдалося оновити
          </p>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {loading ? (
          <p className="muted" role="status">
            Завантажуємо спогади…
          </p>
        ) : (latest ? latestMemories.length : items.length) === 0 ? (
          !error && (
            <p className="empty-state">
              {emptyMessage(latest ? 'ALL' : mediaTypeFilter, selectedAlbumId)}
            </p>
          )
        ) : latest ? (
          <MemoryList memories={latestMemories} {...actions} />
        ) : (
          <MemoryGrid
            key={`${selectedCollectionId}-${selectedAlbumId ?? 'all'}-${mediaTypeFilter}-${person?.id}`}
            items={items}
            {...actions}
            selectedMemoryIds={selectedMemoryIds}
            onToggleSelection={person ? undefined : toggleMemorySelection}
            hasMore={previewHasMore}
            loadingMore={loadingPreview}
            loadError={previewLoadError}
            onNearEnd={loadNextPreviewChunk}
            onRetry={loadNextPreviewChunk}
          />
        )}
      </div>
    </section>
  );
}
