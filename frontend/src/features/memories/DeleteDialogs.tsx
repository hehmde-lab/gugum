import { api, Memory } from '../../api';
import { DialogProps } from './dialogs';
import { Dialog } from '../../shared/Dialog';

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
  adjustAlbumCounts,
  loadAlbumSummaries,
  albumPage,
  loadMemories,
  replaceMemoryInFeeds,
  memoryToDelete,
  setMemoryToDelete,
  closeViewer,
  selectedAlbumId,
  removeMemoryFromFeeds,
}: DialogProps & {
  selectedMemoryIds: Set<number>;
  setSelectedMemoryIds: React.Dispatch<React.SetStateAction<Set<number>>>;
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
  memoryToDelete: Memory | undefined;
  setMemoryToDelete: (value: Memory | undefined) => void;
  closeViewer: () => void;
  selectedAlbumId: number | undefined;
  removeMemoryFromFeeds: (id: number) => void;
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
      removeMemoryFromFeeds(memoryToDelete.id);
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
  async function deleteSelectedMemories() {
    if (!selected || selectedMemoryIds.size === 0) return;
    const ids = [...selectedMemoryIds];
    setSaving(true);
    setError(undefined);
    try {
      const scrollPosition = window.scrollY;
      await Promise.all(
        ids.map((memoryId) => api.deleteMemory(session.accessToken, selected.id, memoryId)),
      );
      ids.forEach((memoryId) => {
        const memory = allMemories.find((candidate) => candidate.id === memoryId);
        removeMemoryFromFeeds(memoryId);
        if (memory) adjustAlbumCounts(new Map(memory.albumIds.map((albumId) => [albumId, -1])));
      });
      void loadAlbumSummaries(selected.id, albumPage, true);
      setSelectedMemoryIds(new Set());
      setActiveDialog(undefined);
      requestAnimationFrame(() => window.scrollTo(0, scrollPosition));
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося видалити вибрані спогади.');
      await loadMemories(selected.id, true);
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
      {activeDialog === 'DELETE_MEMORIES' && (
        <Dialog title="Перемістити вибрані у видалені" onClose={closeDialog}>
          <div className="dialog-form">
            <p>
              Перемістити вибрані спогади: <strong>{selectedMemoryIds.size}</strong>?
            </p>
            <p className="muted">
              Вони зникнуть зі звичайного перегляду. Їх можна буде відновити протягом 7 днів, після
              чого спогади та медіафайли будуть видалені назавжди.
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
                onClick={() => void deleteSelectedMemories()}
                disabled={saving}
              >
                {saving ? 'Переміщуємо…' : 'Так, перемістити вибрані'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
