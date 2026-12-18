import { useAccountName } from '../../../shared/accountNames';
import { DeletedMemory } from '../../../api';
import { DeleteIcon, RestoreIcon } from '../icons';
import { previewAsset, browseUrl } from '../previews';
import { formatDate } from '../../../shared/format';

export function DeletedMemoriesBucket({
  memories,
  selectedIds,
  busy,
  onToggle,
  onRestore,
  onRestoreSelected,
  onDelete,
  onDeleteSelected,
}: {
  memories: DeletedMemory[];
  selectedIds: Set<number>;
  busy: boolean;
  onToggle: (memoryId: number) => void;
  onRestore: (memoryId: number) => void;
  onRestoreSelected: () => void;
  onDelete: (memory: DeletedMemory) => void;
  onDeleteSelected: () => void;
}) {
  const accountName = useAccountName();
  if (memories.length === 0) {
    return <p className="empty-state deleted-memory-empty">У видалених спогадах поки порожньо.</p>;
  }

  return (
    <div className="deleted-memory-bucket">
      <div className="deleted-memory-toolbar">
        <p>
          <strong>{memories.length}</strong> спогадів очікують остаточного видалення
        </p>
        <div className="deleted-memory-selection">
          <span aria-live="polite">{selectedIds.size}</span>
          <button
            type="button"
            className="secondary"
            onClick={onRestoreSelected}
            disabled={busy || selectedIds.size === 0}
          >
            <RestoreIcon /> Відновити вибрані
          </button>
          <button
            type="button"
            className="danger-button"
            onClick={onDeleteSelected}
            disabled={busy || selectedIds.size === 0}
          >
            <DeleteIcon /> Видалити назавжди
          </button>
        </div>
      </div>
      <div className="deleted-memory-grid">
        {memories.map((memory) => {
          const asset = previewAsset(memory);
          return (
            <article
              className={
                selectedIds.has(memory.id) ? 'deleted-memory-card selected' : 'deleted-memory-card'
              }
              key={memory.id}
            >
              <button
                type="button"
                className="deleted-memory-select"
                onClick={() => onToggle(memory.id)}
                aria-pressed={selectedIds.has(memory.id)}
                aria-label={`Вибрати спогад ${memory.title}`}
              >
                {selectedIds.has(memory.id) ? '✓' : ''}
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
                <p>
                  Видалив(-ла): <strong>{accountName(memory.deletedByEmail)}</strong>
                </p>
                <p>Переміщено: {formatDate(memory.deletedAt)}</p>
                <p className="deleted-memory-deadline">Назавжди: {formatDate(memory.purgeAt)}</p>
                <button
                  type="button"
                  className="secondary deleted-memory-restore"
                  onClick={() => onRestore(memory.id)}
                  disabled={busy}
                >
                  <RestoreIcon /> Відновити
                </button>
                <button
                  type="button"
                  className="danger-button deleted-memory-permanent"
                  onClick={() => onDelete(memory)}
                  disabled={busy}
                >
                  <DeleteIcon /> Видалити назавжди
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
