import { CoverPrompt } from '../albums/AlbumEditor';
import type { AlbumEditor } from '../albums/useAlbumEditor';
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
import { DateFilter } from './DateFilter';

function gridKey({
  selectedCollectionId,
  selectedAlbumId,
  mediaTypeFilter,
  people,
  range,
}: Navigation) {
  return JSON.stringify([
    selectedCollectionId,
    selectedAlbumId,
    mediaTypeFilter,
    people.active?.id,
    range,
  ]);
}

function emptyMessage(
  { memoryView, mediaTypeFilter, selectedAlbumId, range, selected, people }: Navigation,
  choosing: boolean,
) {
  if (choosing) return 'В альбомі ще немає готових фото чи відео для обкладинки.';
  if (range) return 'За цей період спогадів немає.';
  const filter = memoryView === 'LATEST' ? 'ALL' : mediaTypeFilter;
  if (filter === 'IMAGE') return 'За цим фільтром фото немає.';
  if (filter === 'VIDEO') return 'За цим фільтром відео немає.';
  if (selected?.phone && selectedAlbumId === undefined && !people.active)
    return 'Тут з’являться фото з телефона';
  return selectedAlbumId === undefined
    ? 'У колекції ще немає спогадів.'
    : 'У вибраному альбомі ще немає спогадів.';
}

export function MemoryFeed({
  selected,
  editor,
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
  editor: AlbumEditor;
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
  const { selectedAlbumId, memoryView, mediaTypeFilter } = navigation;
  const person = navigation.people.active;
  const { latestMemories, previewItems, error } = cache;
  const {
    loading,
    previewHasMore,
    previewTotalItems,
    loadingPreview,
    previewLoadError,
    feedStale,
    loadNextPreviewChunk,
  } = feed;
  const { albumSummariesStale } = albumData;
  const { selectedMemoryIds, toggleMemorySelection, downloadMemoryAsset } = selection;
  const albumName =
    selectedAlbumId === undefined ? undefined : (editor.album?.name ?? 'Вибраний альбом');
  const choosing = editor.mode === 'cover';
  const latest = memoryView === 'LATEST';
  const count = latest ? latestMemories.length : previewTotalItems;
  const items = previewItems.map(({ memory, assetId }) => ({
    memory,
    asset: assetId ? memory.assets.find((asset) => asset.id === assetId) : undefined,
  }));
  const openSelected = selectedAction(items, selection, openMemoryViewer);
  const unavailable =
    choosing &&
    !previewHasMore &&
    !items.some(({ asset }) => asset?.previewUrl && asset.status === 'READY');
  const filtered = !latest && mediaTypeFilter !== 'ALL';
  const actions = {
    onOpen: openMemoryViewer,
    onDownload: downloadMemoryAsset,
    canDelete: selected.canContribute && !person && !choosing,
    onDelete: requestMemoryDeletion,
  };

  return (
    <section
      className={latest ? 'memory-feed latest-memory-feed' : 'memory-feed'}
      aria-label={`Спогади в колекції ${selected.name}`}
    >
      {choosing ? (
        <CoverPrompt editor={editor} />
      ) : (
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
      )}
      {!choosing && (
        <DateFilter key={`${selected.id}:${cache.accessRevision}`} navigation={navigation} />
      )}
      {!latest && !person && !choosing && (
        <FeedActions
          selection={selection}
          canContribute={selected.canContribute}
          album={albumName}
          filtered={filtered}
          dateFiltered={!!navigation.range}
          onOpen={openSelected}
        />
      )}
      {filtered && !loadingPreview && !previewHasMore && selection.hasUnshownMemories && (
        <p className="muted" role="status">
          Вибрано також спогади, яких не видно за цим фільтром.
        </p>
      )}
      <div
        id="memory-results"
        role={choosing ? 'group' : 'tabpanel'}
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
        ) : unavailable || (latest ? latestMemories.length : items.length) === 0 ? (
          !error && <p className="empty-state">{emptyMessage(navigation, choosing)}</p>
        ) : latest ? (
          <MemoryList memories={latestMemories} {...actions} />
        ) : (
          <MemoryGrid
            key={gridKey(navigation)}
            items={items}
            {...actions}
            selectedMemoryIds={selectedMemoryIds}
            coverEditor={choosing ? editor : undefined}
            onToggleSelection={person || choosing ? undefined : toggleMemorySelection}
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

function selectedAction(
  items: { memory: Memory; asset?: Asset }[],
  selection: Selection,
  open: (memory: Memory, asset?: Asset) => void,
) {
  if (selection.selectedMemoryIds.size !== 1) return;
  const single = items.find(({ memory }) => selection.selectedMemoryIds.has(memory.id));
  if (!single) return;
  return () => {
    const assetId = selection.getSelectedAssetId(single.memory.id);
    const item = items.find(
      ({ memory, asset }) => memory.id === single.memory.id && asset?.id === assetId,
    );
    open(single.memory, item?.asset ?? single.asset);
  };
}
