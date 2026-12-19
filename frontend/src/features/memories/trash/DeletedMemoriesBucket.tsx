import { useAccountName } from '../../../shared/accountNames';
import { DeletedPage } from '../../../api';
import { DeleteIcon, RestoreIcon } from '../icons';
import { previewAsset, browseUrl } from '../previews';
import { formatDate } from '../../../shared/format';
import { capture } from '../capture';
import type { TrashEntry } from './applyTrashAction';

function TrashPages({
  page,
  busy,
  onPage,
  bottom,
}: {
  page: DeletedPage;
  busy: boolean;
  onPage: (page: number) => void;
  bottom?: boolean;
}) {
  const { size, totalItems, hasMore } = page;
  return (
    <div className="trash-pages">
      <span aria-live="polite">
        {page.page * size + 1}–{page.page * size + page.items.length} із {totalItems}
      </span>
      {totalItems > size && (
        <>
          <button
            type="button"
            className="secondary"
            aria-label={bottom ? 'Назад' : 'Попередня сторінка'}
            disabled={busy || page.page === 0}
            onClick={() => onPage(page.page - 1)}
          >
            ←
          </button>
          <button
            type="button"
            className="secondary"
            aria-label={bottom ? 'Далі' : 'Наступна сторінка'}
            disabled={busy || !hasMore}
            onClick={() => onPage(page.page + 1)}
          >
            →
          </button>
        </>
      )}
    </div>
  );
}

export function DeletedMemoriesBucket({
  page,
  selected,
  busy,
  onPage,
  onSelect,
  onSelectAll,
  onRestore,
  onDelete,
}: {
  page: DeletedPage;
  selected: Map<number, string>;
  busy: boolean;
  onPage: (page: number) => void;
  onSelect: (entries: Map<number, string>) => void;
  onSelectAll: () => void;
  onRestore: (entries: TrashEntry[]) => void;
  onDelete: (entries: TrashEntry[], title?: string) => void;
}) {
  const accountName = useAccountName();
  const { items: memories, totalItems, size } = page;
  if (memories.length === 0) {
    return <p className="empty-state deleted-memory-empty">У видалених спогадах поки порожньо.</p>;
  }
  const pageEntries = memories.map<TrashEntry>(({ id, deletedAt }) => [id, deletedAt]);
  const pageSelected = pageEntries.every(([id, at]) => selected.get(id) === at);
  function toggle(entries: TrashEntry[], remove: boolean) {
    const next = new Map(selected);
    for (const [id, at] of entries) {
      if (remove) next.delete(id);
      else next.set(id, at);
    }
    onSelect(next);
  }

  return (
    <div className="deleted-memory-bucket">
      <div className="deleted-memory-toolbar">
        <TrashPages page={page} busy={busy} onPage={onPage} />
        <div className="trash-options">
          {totalItems > size && (
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => toggle(pageEntries, pageSelected)}
            >
              {pageSelected ? 'Зняти вибір зі сторінки' : 'Вибрати сторінку'}
            </button>
          )}
          <button type="button" className="secondary" disabled={busy} onClick={onSelectAll}>
            Вибрати всі
          </button>
          {!!selected.size && (
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => onSelect(new Map())}
            >
              Очистити вибір
            </button>
          )}
        </div>
        {!!selected.size && (
          <div className="deleted-memory-selection">
            <span aria-live="polite">Вибрано {selected.size}</span>
            <button
              type="button"
              className="secondary"
              onClick={() => onRestore([...selected])}
              disabled={busy}
            >
              <RestoreIcon /> Відновити вибрані
            </button>
            <button
              type="button"
              className="danger-button"
              onClick={() => onDelete([...selected])}
              disabled={busy}
              aria-label="Видалити вибрані назавжди"
            >
              <DeleteIcon /> Видалити назавжди
            </button>
          </div>
        )}
      </div>
      <div className="deleted-memory-grid">
        {memories.map((memory, index) => {
          const checked = selected.get(memory.id) === memory.deletedAt;
          const entry = pageEntries[index];
          const asset = previewAsset(memory);
          const { capturedAt, unzoned } = capture(memory);
          return (
            <article
              className={checked ? 'deleted-memory-card selected' : 'deleted-memory-card'}
              key={memory.id}
            >
              <button
                type="button"
                className="deleted-memory-select"
                onClick={() => toggle([entry], checked)}
                disabled={busy}
                aria-pressed={checked}
                aria-label={`Вибрати спогад ${memory.title}`}
              >
                {checked ? '✓' : ''}
              </button>
              <div className="deleted-memory-preview">
                {browseUrl(asset) ? (
                  <img src={browseUrl(asset)} alt="" loading="lazy" decoding="async" />
                ) : (
                  <span aria-hidden="true">✦</span>
                )}
              </div>
              <div className="deleted-memory-details">
                <h3>{memory.title}</h3>
                {capturedAt && <p>Створено {formatDate(capturedAt, unzoned)}</p>}
                <p>
                  Видалив(-ла): <strong>{accountName(memory.deletedByEmail)}</strong>
                </p>
                <p>Переміщено: {formatDate(memory.deletedAt)}</p>
                <p className="deleted-memory-deadline">Назавжди: {formatDate(memory.purgeAt)}</p>
                <button
                  type="button"
                  className="secondary deleted-memory-restore"
                  onClick={() => onRestore([entry])}
                  disabled={busy}
                >
                  <RestoreIcon /> Відновити
                </button>
                <button
                  type="button"
                  className="danger-button deleted-memory-permanent"
                  onClick={() => onDelete([entry], memory.title)}
                  disabled={busy}
                >
                  <DeleteIcon /> Видалити назавжди
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {totalItems > size && <TrashPages page={page} busy={busy} onPage={onPage} bottom />}
    </div>
  );
}
