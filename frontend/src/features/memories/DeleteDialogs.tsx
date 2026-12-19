import { api, Memory } from '../../api';
import { DialogProps } from './dialogs';
import { Dialog } from '../../shared/Dialog';
import { BulkTrashDialog } from './trash/BulkTrashDialog';

export function DeleteDialogs({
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
  setSelectedMemoryIds,
  allMemories,
  onTrashed,
  adjustAlbumCounts,
  loadAlbumSummaries,
  albumPage,
  loadMemories,
  replaceMemoryInFeeds,
  memoryToDelete,
  setMemoryToDelete,
  closeViewer,
  selectedAlbumId,
}: DialogProps & {
  selectedMemoryIds: Set<number>;
  setSelectedMemoryIds: React.Dispatch<React.SetStateAction<Set<number>>>;
  allMemories: Memory[];
  onTrashed: (ids: Set<number>, resetPagination?: boolean) => void;
  adjustAlbumCounts: (changes: Map<number, number>) => void;
  loadAlbumSummaries: (
    collectionId: number,
    page: number,
    preserveError?: boolean,
  ) => Promise<void>;
  albumPage: number;
  loadMemories: (collectionId: number, preserveError?: boolean) => Promise<void>;
  replaceMemoryInFeeds: (updated: Memory) => void;
  memoryToDelete: Memory | undefined;
  setMemoryToDelete: (value: Memory | undefined) => void;
  closeViewer: () => void;
  selectedAlbumId: number | undefined;
}) {
  const warning = !selected?.global && (
    <p className="muted">
      Після переміщення у видалені позначки людей і тварин на всіх фото цих спогадів зникнуть без
      можливості відновлення.
    </p>
  );
  async function deleteMemory() {
    if (!selected || !memoryToDelete) return;
    setSaving(true);
    setError(undefined);
    try {
      const scrollPosition = window.scrollY;
      await api.deleteMemory(session.accessToken, selected.id, memoryToDelete.id);
      onTrashed(new Set([memoryToDelete.id]));
      adjustAlbumCounts(new Map(memoryToDelete.albumIds.map((albumId) => [albumId, -1])));
      setSelectedMemoryIds((current) => {
        const next = new Set(current);
        next.delete(memoryToDelete.id);
        return next;
      });
      void loadAlbumSummaries(selected.id, albumPage, true);
      setMemoryToDelete(undefined);
      closeViewer();
      setActiveDialog(undefined);
      requestAnimationFrame(() => window.scrollTo(0, scrollPosition));
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося видалити спогад.');
    } finally {
      setSaving(false);
    }
  }
  async function removeMemoryFromAlbum() {
    if (!selected || !memoryToDelete || selectedAlbumId === undefined) return;
    setSaving(true);
    setError(undefined);
    try {
      const updated = await api.updateAlbumMembership(
        session.accessToken,
        selected.id,
        memoryToDelete.id,
        selectedAlbumId,
        'REMOVE_FROM_ALBUM',
      );
      replaceMemoryInFeeds(updated);
      const changes = new Map<number, number>();
      memoryToDelete.albumIds
        .filter((id) => !updated.albumIds.includes(id))
        .forEach((id) => changes.set(id, -1));
      updated.albumIds
        .filter((id) => !memoryToDelete.albumIds.includes(id))
        .forEach((id) => changes.set(id, 1));
      adjustAlbumCounts(changes);
      void loadAlbumSummaries(selected.id, albumPage, true);
      setMemoryToDelete(undefined);
      closeViewer();
      setActiveDialog(undefined);
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося прибрати спогад з альбому.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {activeDialog === 'DELETE_MEMORY_FROM_ALBUM' && memoryToDelete && (
        <Dialog title="Прибрати або видалити спогад" onClose={closeDialog}>
          <div className="dialog-form">
            <p>
              Спогад <strong>«{memoryToDelete.title}»</strong> є ще в інших альбомах.
            </p>
            <p className="muted">
              Можна прибрати його лише з цього альбому або назавжди видалити спогад і всі медіафайли
              звідусіль.
            </p>
            {warning}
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
                className="secondary"
                onClick={() => void removeMemoryFromAlbum()}
                disabled={saving}
              >
                {saving ? 'Прибираємо…' : 'Прибрати лише з цього альбому'}
              </button>
              <button
                type="button"
                className="danger-button"
                onClick={() => void deleteMemory()}
                disabled={saving}
              >
                {saving ? 'Переміщуємо…' : 'Перемістити у видалені'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {activeDialog === 'DELETE_MEMORY' && memoryToDelete && (
        <Dialog title="Перемістити у видалені" onClose={closeDialog}>
          <div className="dialog-form">
            <p>
              Перемістити спогад <strong>«{memoryToDelete.title}»</strong> у видалені?
            </p>
            <p className="muted">
              Спогад і його медіафайли зникнуть зі звичайного перегляду. Їх можна буде відновити
              протягом 7 днів, після чого вони будуть видалені назавжди.
            </p>
            {warning}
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
                className="danger-button"
                onClick={() => void deleteMemory()}
                disabled={saving}
              >
                {saving ? 'Переміщуємо…' : 'Так, перемістити'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {activeDialog === 'DELETE_MEMORIES' && selected?.canContribute && (
        <BulkTrashDialog
          collectionId={selected.id}
          session={session}
          selectedIds={selectedMemoryIds}
          onClose={closeDialog}
          onTrashed={(ids) => {
            onTrashed(ids, true);
            setSelectedMemoryIds((current) => new Set([...current].filter((id) => !ids.has(id))));
            const changes = new Map<number, number>();
            for (const memory of allMemories) {
              if (!ids.has(memory.id)) continue;
              for (const id of memory.albumIds) changes.set(id, (changes.get(id) ?? 0) - 1);
            }
            adjustAlbumCounts(changes);
            void loadAlbumSummaries(selected.id, albumPage, true);
            void loadMemories(selected.id, true);
          }}
          onDenied={(reason) => {
            setActiveDialog(undefined);
            handleRequestError(reason, 'Не вдалося перемістити вибрані спогади.');
          }}
        >
          {warning}
        </BulkTrashDialog>
      )}
    </>
  );
}
