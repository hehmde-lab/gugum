import { Collection } from '../../../api';
import {
  DownloadIcon,
  DeleteIcon,
  ClearSelectionIcon,
  SelectAllIcon,
  AlbumMembershipIcon,
} from '../icons';
import { MemoryView } from '../../../shared/navigation';

export function FeedActions({
  memoryView,
  selectedMemoryIds,
  selectedAlbumId,
  selectCurrentAlbumMemories,
  selectedAlbumName,
  setSelectedMemoryIds,
  downloadSelectedMemories,
  selectedDownloadCount,
  selected,
  requestBulkAlbumMembership,
  requestSelectedMemoriesDeletion,
  feedStale,
  albumSummariesStale,
  revalidateVisibleData,
  loadingPreview,
  loading,
  currentMemoryViewCount,
}: {
  memoryView: MemoryView;
  selectedMemoryIds: Set<number>;
  selectedAlbumId?: number;
  selectCurrentAlbumMemories: () => void;
  selectedAlbumName?: string;
  setSelectedMemoryIds: (ids: Set<number>) => void;
  downloadSelectedMemories: () => void;
  selectedDownloadCount: number;
  selected: Collection;
  requestBulkAlbumMembership: () => void;
  requestSelectedMemoriesDeletion: () => void;
  feedStale: boolean;
  albumSummariesStale: boolean;
  revalidateVisibleData: (id: number) => void;
  loadingPreview: boolean;
  loading: boolean;
  currentMemoryViewCount: number;
}) {
  return (
    <div className="collection-overview-actions">
      {memoryView === 'ALL' && (
        <div className="bulk-action-controls" aria-label="Дії з вибраними спогадами">
          <span className="bulk-selection-count" aria-live="polite">
            {selectedMemoryIds.size}
          </span>
          {selectedAlbumId !== undefined && (
            <button
              type="button"
              className="bulk-icon-action select-all"
              onClick={() => void selectCurrentAlbumMemories()}
              aria-label={`Вибрати всі спогади в альбомі ${selectedAlbumName ?? ''}`}
              title="Вибрати всі спогади в альбомі"
            >
              <SelectAllIcon />
            </button>
          )}
          <button
            type="button"
            className="bulk-icon-action"
            onClick={() => setSelectedMemoryIds(new Set())}
            disabled={selectedMemoryIds.size === 0}
            aria-label="Очистити вибір"
            title="Очистити вибір"
          >
            <ClearSelectionIcon />
          </button>
          <button
            type="button"
            className="bulk-icon-action download"
            onClick={downloadSelectedMemories}
            disabled={selectedDownloadCount === 0}
            aria-label={`Завантажити файли з вибраних спогадів: ${selectedDownloadCount}`}
            title="Завантажити вибрані"
          >
            <DownloadIcon />
          </button>
          {selected.canContribute && (
            <button
              type="button"
              className="bulk-icon-action album"
              onClick={() => void requestBulkAlbumMembership()}
              disabled={selectedMemoryIds.size === 0}
              aria-label={`Додати або перемістити вибрані спогади до альбому: ${selectedMemoryIds.size}`}
              title="Додати або перемістити до альбому"
            >
              <AlbumMembershipIcon />
            </button>
          )}
          {selected.canContribute && (
            <button
              type="button"
              className="bulk-icon-action danger"
              onClick={requestSelectedMemoriesDeletion}
              disabled={selectedMemoryIds.size === 0}
              aria-label="Видалити вибрані"
              title="Видалити вибрані"
            >
              <DeleteIcon />
            </button>
          )}
        </div>
      )}
      {(feedStale || albumSummariesStale) && (
        <span className="cache-stale-notice" role="status">
          Дані не вдалося оновити
        </span>
      )}
      <button
        type="button"
        className="secondary collection-refresh-button overview-refresh-button"
        onClick={() => revalidateVisibleData(selected.id)}
        disabled={loadingPreview}
        aria-label="Оновити видимі дані"
        title="Оновити видимі дані"
      >
        <span className="collection-refresh-icon" aria-hidden="true">
          ↻
        </span>
      </button>
      {!loading && <span className="memory-count">{currentMemoryViewCount}</span>}
    </div>
  );
}
