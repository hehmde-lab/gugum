import { AlbumEditMenu } from '../albums/AlbumEditor';
import type { AlbumEditor } from '../albums/useAlbumEditor';
import type { KeyboardEvent } from 'react';
import type { MediaTypeFilter } from '../../../shared/navigation';
import type { Navigation } from '../useCollectionNavigation';
import { AddMemoryIcon, DeletedMemoriesIcon, SelectAllIcon } from '../icons';
import { ShellIcon, ShellMenu } from '../ShellMenu';

const filterNames = { ALL: 'Усі типи', IMAGE: 'Фото', VIDEO: 'Відео' };

function MediaFilter({
  value,
  onChange,
  onSelectAll,
}: {
  value: MediaTypeFilter;
  onChange: (value: MediaTypeFilter) => void;
  onSelectAll?: () => void;
}) {
  return (
    <ShellMenu
      className="filter-menu"
      label={`Тип медіа · ${filterNames[value]}`}
      trigger={
        <>
          <ShellIcon name={value} />
          {filterNames[value]}
          <ShellIcon name="down" />
        </>
      }
    >
      {(Object.keys(filterNames) as MediaTypeFilter[]).map((key) => (
        <button
          type="button"
          key={key}
          role="menuitemradio"
          aria-checked={value === key}
          onClick={() => onChange(key)}
          tabIndex={-1}
        >
          <ShellIcon name={key} />
          {filterNames[key]}
          {value === key && <ShellIcon name="check" />}
        </button>
      ))}
      {onSelectAll && (
        <button role="menuitem" type="button" tabIndex={-1} onClick={onSelectAll}>
          <SelectAllIcon />
          {value === 'ALL'
            ? 'Вибрати всі спогади в альбомі'
            : 'Вибрати весь альбом незалежно від фільтра'}
        </button>
      )}
    </ShellMenu>
  );
}

export function FeedTabs({
  navigation,
  editor,
  albumName,
  count,
  canContribute,
  onSelectAll,
  onRefresh,
  onOpenTrash,
  onUpload,
  refreshing,
}: {
  navigation: Navigation;
  editor: AlbumEditor;
  albumName?: string;
  count?: number;
  canContribute: boolean;
  onSelectAll?: () => void;
  onRefresh: () => void;
  onOpenTrash: () => void;
  onUpload: () => void;
  refreshing: boolean;
}) {
  const { memoryView, setMemoryView, mediaTypeFilter, setMediaTypeFilter } = navigation;
  function moveTab(event: KeyboardEvent) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const tabs = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    const index = event.key === 'Home' ? 0 : event.key === 'End' || memoryView === 'LATEST' ? 1 : 0;
    tabs[index].focus();
    tabs[index].click();
  }

  return (
    <div className="feed-tabs">
      <div role="tablist" aria-label="Вигляд спогадів" onKeyDown={moveTab}>
        {(['LATEST', 'ALL'] as const).map((view) => {
          const active = memoryView === view;
          const label = view === 'LATEST' ? 'Останні' : (albumName ?? 'Усі спогади');
          return (
            <button
              type="button"
              key={view}
              role="tab"
              aria-selected={active}
              aria-controls="memory-results"
              tabIndex={active ? 0 : -1}
              onClick={() => setMemoryView(view)}
              title={label}
              aria-label={label}
              aria-describedby={active && count !== undefined ? 'memory-count' : undefined}
            >
              <span>{label}</span>
              {active && count !== undefined && <small id="memory-count">{count}</small>}
            </button>
          );
        })}
      </div>
      <AlbumEditMenu editor={editor} />
      {memoryView === 'ALL' && (
        <MediaFilter
          value={mediaTypeFilter}
          onChange={setMediaTypeFilter}
          onSelectAll={onSelectAll}
        />
      )}
      <button
        type="button"
        className="feed-refresh"
        onClick={onRefresh}
        disabled={refreshing}
        aria-label="Оновити видимі дані"
        title="Оновити видимі дані"
      >
        <ShellIcon name="refresh" />
      </button>
      {canContribute && (
        <>
          <button
            type="button"
            className="feed-trash"
            onClick={onOpenTrash}
            aria-label="Відкрити видалені спогади"
            title="Видалені спогади"
          >
            <DeletedMemoriesIcon />
          </button>
          <button
            type="button"
            className="feed-add"
            onClick={onUpload}
            aria-label="Додати спогад"
            title="Додати спогад"
          >
            <AddMemoryIcon />
          </button>
        </>
      )}
    </div>
  );
}
