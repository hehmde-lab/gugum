import { ReactNode } from 'react';
import { Selection } from './useSelection';
import {
  AlbumMembershipIcon,
  ClearSelectionIcon,
  DeleteIcon,
  DownloadIcon,
  ExpandIcon,
  SelectAllIcon,
} from '../icons';

function Action({
  label,
  title = label,
  onClick,
  children,
  disabled,
  className,
}: {
  label: string;
  title?: string;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      onClick={onClick}
      aria-label={title}
      title={title}
    >
      {children}
      <span>{label}</span>
    </button>
  );
}

export function FeedActions({
  selection,
  album,
  filtered,
  dateFiltered,
  canContribute,
  onOpen,
}: {
  selection: Selection;
  album?: string;
  filtered: boolean;
  dateFiltered: boolean;
  canContribute: boolean;
  onOpen?: () => void;
}) {
  const count = selection.selectedMemoryIds.size;
  if (!count) return null;
  return (
    <div className="selection-tools" role="group" aria-label="Дії з вибраними спогадами">
      <span aria-live="polite">Вибрано {count}</span>
      {album !== undefined && (
        <Action
          label={dateFiltered ? 'За період' : filtered ? 'Весь альбом' : 'Вибрати всі'}
          title={
            dateFiltered
              ? 'Вибрати всі типи медіа в альбомі за цей період'
              : filtered
                ? 'Вибрати весь альбом незалежно від фільтра'
                : `Вибрати всі спогади в альбомі ${album}`.trim()
          }
          onClick={selection.selectCurrentAlbumMemories}
        >
          <SelectAllIcon />
        </Action>
      )}
      <Action label="Скасувати" title="Очистити вибір" onClick={selection.clearSelection}>
        <ClearSelectionIcon />
      </Action>
      <div className="selection-files">
        {onOpen && (
          <Action label="Відкрити" title="Відкрити вибраний спогад" onClick={onOpen}>
            <ExpandIcon expanded={false} />
          </Action>
        )}
        <Action
          label="Завантажити"
          title="Завантажити файли з вибраних спогадів"
          onClick={selection.downloadSelectedMemories}
          disabled={!selection.canDownloadSelection}
        >
          <DownloadIcon />
        </Action>
        {canContribute && (
          <>
            <Action
              label="До альбому"
              title="Додати або перемістити вибрані спогади до альбому"
              onClick={selection.requestBulkAlbumMembership}
            >
              <AlbumMembershipIcon />
            </Action>
            <Action
              className="selection-delete"
              label="Видалити"
              title="Видалити вибрані"
              onClick={selection.requestSelectedMemoriesDeletion}
            >
              <DeleteIcon />
            </Action>
          </>
        )}
      </div>
    </div>
  );
}
