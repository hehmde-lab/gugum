import { Collection, Asset, Memory } from '../../../api';
import { MediaTypeFilter } from '../../../shared/navigation';
import { Navigation } from '../useCollectionNavigation';
import { BrowseCache } from '../useBrowseCache';
import { useAlbums } from '../albums/useAlbums';
import { useMemoryFeed } from './useMemoryFeed';
import { Selection } from './useSelection';
import { MemoryList } from './MemoryList';
import { MemoryGrid } from './MemoryGrid';
import { FeedActions } from './FeedActions';
export function MemoryFeed({
  selected,
  navigation,
  cache,
  feed,
  albumData,
  selection,
  revalidateVisibleData,
  openMemoryViewer,
  requestMemoryDeletion,
}: {
  selected: Collection;
  navigation: Navigation;
  cache: BrowseCache;
  feed: ReturnType<typeof useMemoryFeed>;
  albumData: ReturnType<typeof useAlbums>;
  selection: Selection;
  revalidateVisibleData: (id: number) => void;
  openMemoryViewer: (memory: Memory, asset?: Asset) => void;
  requestMemoryDeletion: (memory: Memory) => void;
}) {
  const {
    selectedAlbumId,
    selectedCollectionId,
    memoryView,
    setMemoryView,
    mediaTypeFilter,
    setMediaTypeFilter,
  } = navigation;
  const { latestMemories, previewItems, albumSummaryPage, error } = cache;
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

  const selectedAlbumName =
    albumSummaryPage.items.find((album) => album.id === selectedAlbumId)?.name ??
    albums.find((album) => album.id === selectedAlbumId)?.name;
  const currentMemoryViewCount =
    memoryView === 'LATEST' ? latestMemories.length : previewTotalItems;
  const allMemoryGridItems: { memory: Memory; asset?: Asset }[] = previewItems.map((item) => ({
    memory: item.memory,
    asset: item.assetId ? item.memory.assets.find((asset) => asset.id === item.assetId) : undefined,
  }));
  return (
    <section
      className={memoryView === 'LATEST' ? 'memory-feed latest-memory-feed' : 'memory-feed'}
      aria-label={`Спогади в колекції ${selected.name}`}
    >
      <div className="section-heading memories-heading">
        <div>
          <p className="eyebrow">Огляд колекції</p>
        </div>
        <FeedActions
          memoryView={memoryView}
          {...selection}
          selectedAlbumId={selectedAlbumId}
          selectedAlbumName={selectedAlbumName}
          selected={selected}
          feedStale={feedStale}
          albumSummariesStale={albumSummariesStale}
          revalidateVisibleData={revalidateVisibleData}
          loadingPreview={loadingPreview}
          loading={loading}
          currentMemoryViewCount={currentMemoryViewCount}
        />
      </div>
      <div className="memory-view-controls">
        <div className="view-tabs" role="tablist" aria-label="Вигляд спогадів">
          <button
            type="button"
            role="tab"
            aria-selected={memoryView === 'LATEST'}
            className={memoryView === 'LATEST' ? 'active' : ''}
            onClick={() => setMemoryView('LATEST')}
          >
            Останні
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={memoryView === 'ALL'}
            className={memoryView === 'ALL' ? 'active' : ''}
            onClick={() => setMemoryView('ALL')}
            title={selectedAlbumName}
          >
            {selectedAlbumName ?? 'Усі спогади'}
          </button>
        </div>
        {memoryView === 'ALL' && (
          <label className="media-filter">
            Тип медіа
            <select
              value={mediaTypeFilter}
              onChange={(event) => setMediaTypeFilter(event.target.value as MediaTypeFilter)}
            >
              <option value="ALL">Усі типи</option>
              <option value="IMAGE">Зображення</option>
              <option value="VIDEO">Відео</option>
            </select>
          </label>
        )}
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p className="muted">Завантажуємо спогади…</p>
      ) : memoryView === 'LATEST' ? (
        latestMemories.length === 0 ? (
          <p className="empty-state">У вибраному альбомі ще немає спогадів.</p>
        ) : (
          <MemoryList memories={latestMemories} onOpen={openMemoryViewer} />
        )
      ) : allMemoryGridItems.length === 0 ? (
        <p className="empty-state">У вибраному альбомі ще немає спогадів.</p>
      ) : (
        <MemoryGrid
          key={`${selectedCollectionId}-${selectedAlbumId ?? 'all'}-${mediaTypeFilter}`}
          items={allMemoryGridItems}
          onOpen={openMemoryViewer}
          onDownload={downloadMemoryAsset}
          canDelete={selected.canContribute}
          onDelete={requestMemoryDeletion}
          selectedMemoryIds={selectedMemoryIds}
          onToggleSelection={toggleMemorySelection}
          hasMore={previewHasMore}
          loadingMore={loadingPreview}
          loadError={previewLoadError}
          onNearEnd={loadNextPreviewChunk}
          onRetry={loadNextPreviewChunk}
        />
      )}
    </section>
  );
}
