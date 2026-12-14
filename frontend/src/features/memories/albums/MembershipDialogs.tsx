import { api, Album, AlbumSummaryPage, Memory } from '../../../api';
import { useAlbumDrop } from './useAlbumDrop';
import { DialogProps } from '../dialogs';
import { DragPreview } from './DragPreview';
import { Dialog } from '../../../shared/Dialog';

export function MembershipDialogs({
  activeDialog,
  setActiveDialog,
  closeDialog,
  saving,
  setSaving,
  error,
  setError,
  handleRequestError,
  selected,
  session,
  selectedMemoryIds,
  allMemories,
  adjustAlbumCounts,
  loadAlbumSummaries,
  albumPage,
  loadMemories,
  replaceMemoryInFeeds,
  albums,
  albumSummaryPage,
  bulkAlbumTargetId,
  setBulkAlbumTargetId,
  bulkAlbumOperation,
  setBulkAlbumOperation,
}: DialogProps & {
  selectedMemoryIds: Set<number>;
  allMemories: Memory[];
  adjustAlbumCounts: (changes: Map<number, number>) => void;
  loadAlbumSummaries: (
    collectionId: number,
    page: number,
    preserveError?: boolean,
  ) => Promise<void>;
  albumPage: number;
  loadMemories: (collectionId: number, preserveError?: boolean) => Promise<void>;
  replaceMemoryInFeeds: (updated: Memory) => void;
  albums: Album[];
  albumSummaryPage: AlbumSummaryPage;
  bulkAlbumTargetId: number;
  setBulkAlbumTargetId: (id: number) => void;
  bulkAlbumOperation: 'ADD' | 'MOVE';
  setBulkAlbumOperation: (operation: 'ADD' | 'MOVE') => void;
}) {
  const { albumMembershipChange, setAlbumMembershipChange, dragPreview } = useAlbumDrop(
    albumSummaryPage,
    setActiveDialog,
  );
  async function changeAlbumMembership(operation: 'ADD' | 'MOVE') {
    if (!selected || !albumMembershipChange) return;
    setSaving(true);
    setError(undefined);
    try {
      const updated = await api.updateAlbumMembership(
        session.accessToken,
        selected.id,
        albumMembershipChange.memory.id,
        albumMembershipChange.target.id,
        operation,
      );
      replaceMemoryInFeeds(updated);
      const changes = new Map<number, number>();
      albumMembershipChange.memory.albumIds
        .filter((id) => !updated.albumIds.includes(id))
        .forEach((id) => changes.set(id, -1));
      updated.albumIds
        .filter((id) => !albumMembershipChange.memory.albumIds.includes(id))
        .forEach((id) => changes.set(id, 1));
      adjustAlbumCounts(changes);
      void loadAlbumSummaries(selected.id, albumPage, true);
      setActiveDialog(undefined);
      setAlbumMembershipChange(undefined);
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося змінити альбоми спогаду.');
    } finally {
      setSaving(false);
    }
  }
  async function changeSelectedAlbumMemberships() {
    if (!selected || selectedMemoryIds.size === 0) return;
    const target = albums.find((album) => album.id === bulkAlbumTargetId);
    if (!target) return;
    const operation = target.noAlbum ? 'MOVE' : bulkAlbumOperation;
    const memoryIds = [...selectedMemoryIds];
    setSaving(true);
    setError(undefined);
    try {
      const updated = await Promise.all(
        memoryIds.map((memoryId) =>
          api.updateAlbumMembership(
            session.accessToken,
            selected.id,
            memoryId,
            target.id,
            operation,
          ),
        ),
      );
      updated.forEach((memory, index) => {
        const previous = allMemories.find((candidate) => candidate.id === memoryIds[index]);
        replaceMemoryInFeeds(memory);
        const changes = new Map<number, number>();
        previous?.albumIds
          .filter((id) => !memory.albumIds.includes(id))
          .forEach((id) => changes.set(id, -1));
        memory.albumIds
          .filter((id) => !previous?.albumIds.includes(id))
          .forEach((id) => changes.set(id, 1));
        adjustAlbumCounts(changes);
      });
      void loadAlbumSummaries(selected.id, albumPage, true);
      setActiveDialog(undefined);
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося змінити альбоми вибраних спогадів.');
      await loadMemories(selected.id, true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {dragPreview && <DragPreview dragPreview={dragPreview} />}
      {activeDialog === 'ALBUM_MEMBERSHIP' && albumMembershipChange && (
        <Dialog title="Змінити альбоми спогаду" onClose={closeDialog}>
          <div className="dialog-form">
            {albumMembershipChange.mode === 'FROM_NO_ALBUM' && (
              <>
                <p>
                  Додати спогад <strong>«{albumMembershipChange.memory.title}»</strong> до альбому{' '}
                  <strong>«{albumMembershipChange.target.name}»</strong>?
                </p>
                <p className="muted">
                  Спогад буде прибрано зі «Спогадів без альбому». Медіафайли не копіюватимуться.
                </p>
              </>
            )}
            {albumMembershipChange.mode === 'TO_NO_ALBUM' && (
              <>
                <p>
                  Перемістити спогад <strong>«{albumMembershipChange.memory.title}»</strong> до{' '}
                  <strong>«{albumMembershipChange.target.name}»</strong>?
                </p>
                <p className="muted">
                  Його буде прибрано з усіх іменованих альбомів. Копію в «Спогадах без альбому»
                  створити неможливо.
                </p>
              </>
            )}
            {albumMembershipChange.mode === 'CHOICE' && (
              <>
                <p>
                  Спогад <strong>«{albumMembershipChange.memory.title}»</strong> уже є в іншому
                  альбомі.
                </p>
                <p className="muted">
                  Можна додати його до «{albumMembershipChange.target.name}» без копіювання
                  медіафайлів або перемістити лише до цього альбому.
                </p>
              </>
            )}
            {albumMembershipChange.mode === 'ALREADY_THERE' && (
              <>
                <p>
                  Цей спогад уже є в альбомі <strong>«{albumMembershipChange.target.name}»</strong>.
                </p>
                <p className="muted">
                  Повторно додати той самий спогад до цього альбому неможливо. Переміщення прибере
                  його з інших альбомів.
                </p>
              </>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <button type="button" className="secondary" onClick={closeDialog}>
                Скасувати
              </button>
              {albumMembershipChange.mode === 'CHOICE' && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => void changeAlbumMembership('ADD')}
                  disabled={saving}
                >
                  {saving ? 'Зберігаємо…' : 'Додати до альбому'}
                </button>
              )}
              {albumMembershipChange.mode === 'FROM_NO_ALBUM' && (
                <button
                  type="button"
                  onClick={() => void changeAlbumMembership('ADD')}
                  disabled={saving}
                >
                  {saving ? 'Зберігаємо…' : 'Так, додати'}
                </button>
              )}
              {albumMembershipChange.mode !== 'FROM_NO_ALBUM' && (
                <button
                  type="button"
                  onClick={() => void changeAlbumMembership('MOVE')}
                  disabled={saving}
                >
                  {saving ? 'Зберігаємо…' : 'Перемістити сюди'}
                </button>
              )}
            </div>
          </div>
        </Dialog>
      )}
      {activeDialog === 'BULK_ALBUM_MEMBERSHIP' && selected && (
        <Dialog title="Альбом для вибраних спогадів" onClose={closeDialog}>
          <div className="dialog-form">
            <p>
              Оберіть альбом і дію для <strong>{selectedMemoryIds.size}</strong> спогадів.
            </p>
            <label>
              Альбом
              <select
                value={bulkAlbumTargetId}
                onChange={(event) => {
                  const targetId = Number(event.target.value);
                  setBulkAlbumTargetId(targetId);
                  if (albums.find((album) => album.id === targetId)?.noAlbum)
                    setBulkAlbumOperation('MOVE');
                }}
              >
                <option value={0}>Спогади без альбому</option>
                {albums
                  .filter((album) => !album.noAlbum)
                  .map((album) => (
                    <option key={album.id} value={album.id}>
                      {album.name}
                    </option>
                  ))}
              </select>
            </label>
            {bulkAlbumTargetId === 0 ? (
              <p className="muted">Спогади буде переміщено до «Спогадів без альбому».</p>
            ) : (
              <label>
                Дія
                <select
                  value={bulkAlbumOperation}
                  onChange={(event) => setBulkAlbumOperation(event.target.value as 'ADD' | 'MOVE')}
                >
                  <option value="ADD">Додати</option>
                  <option value="MOVE">Перемістити</option>
                </select>
              </label>
            )}
            {bulkAlbumTargetId !== 0 && (
              <p className="muted">
                {bulkAlbumOperation === 'ADD'
                  ? 'Додати спогади до обраного альбому.'
                  : 'Перемістити спогади до обраного альбому.'}
              </p>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <button type="button" className="secondary" onClick={closeDialog}>
                Скасувати
              </button>
              <button
                type="button"
                onClick={() => void changeSelectedAlbumMemberships()}
                disabled={saving || selectedMemoryIds.size === 0}
              >
                {saving
                  ? 'Зберігаємо…'
                  : bulkAlbumTargetId === 0 || bulkAlbumOperation === 'MOVE'
                    ? 'Перемістити'
                    : 'Додати'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
