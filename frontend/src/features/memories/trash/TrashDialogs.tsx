import { useCallback, useEffect, useState } from 'react';
import { api, DeletedMemory } from '../../../api';
import { DialogProps } from '../dialogs';
import { DeletedMemoriesBucket } from './DeletedMemoriesBucket';
import { Dialog } from '../../../shared/Dialog';

export function TrashDialogs({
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
  adjustAlbumCounts,
  revalidateVisibleData,
  loadAlbumSummaries,
  albumPage,
}: DialogProps & {
  adjustAlbumCounts: (changes: Map<number, number>) => void;
  revalidateVisibleData: (collectionId: number) => void;
  loadAlbumSummaries: (
    collectionId: number,
    page: number,
    preserveError?: boolean,
  ) => Promise<void>;
  albumPage: number;
}) {
  const [deletedMemories, setDeletedMemories] = useState<DeletedMemory[]>([]);
  const [deletedMemoryToDelete, setDeletedMemoryToDelete] = useState<DeletedMemory>();
  const [selectedDeletedMemoryIds, setSelectedDeletedMemoryIds] = useState<Set<number>>(new Set());
  const [loadingDeleted, setLoadingDeleted] = useState(false);
  const selectedCollectionId = selected?.id;
  const loadDeletedMemories = useCallback(
    async (collectionId: number, preserveError = false) => {
      setLoadingDeleted(true);
      try {
        setDeletedMemories(await api.listDeletedMemories(session.accessToken, collectionId));
        if (!preserveError) setError(undefined);
      } catch (reason) {
        handleRequestError(reason, 'Не вдалося завантажити видалені спогади.');
      } finally {
        setLoadingDeleted(false);
      }
    },
    [handleRequestError, session.accessToken, setError],
  );
  useEffect(() => {
    setSelectedDeletedMemoryIds(new Set());
    setDeletedMemories([]);
  }, [selectedCollectionId]);
  useEffect(() => {
    if (selectedCollectionId && activeDialog === 'DELETED_MEMORIES')
      void loadDeletedMemories(selectedCollectionId);
  }, [activeDialog, loadDeletedMemories, selectedCollectionId]);
  function toggleDeletedMemorySelection(memoryId: number) {
    setSelectedDeletedMemoryIds((current) => {
      const next = new Set(current);
      if (next.has(memoryId)) next.delete(memoryId);
      else next.add(memoryId);
      return next;
    });
  }
  async function restoreDeletedMemories(memoryIds: number[]) {
    if (!selected || memoryIds.length === 0) return;
    setSaving(true);
    setError(undefined);
    try {
      const restored = await Promise.all(
        memoryIds.map((memoryId) => api.restoreMemory(session.accessToken, selected.id, memoryId)),
      );
      setSelectedDeletedMemoryIds(new Set());
      setDeletedMemories((current) => current.filter((memory) => !memoryIds.includes(memory.id)));
      restored.forEach((memory) =>
        adjustAlbumCounts(new Map(memory.albumIds.map((albumId) => [albumId, 1]))),
      );
      revalidateVisibleData(selected.id);
      void loadDeletedMemories(selected.id, true);
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося відновити вибрані спогади.');
      await loadDeletedMemories(selected.id, true);
    } finally {
      setSaving(false);
    }
  }
  function requestPermanentDeletion(memory: DeletedMemory) {
    setDeletedMemoryToDelete(memory);
    setError(undefined);
    setActiveDialog('PERMANENTLY_DELETE_MEMORY');
  }
  function requestSelectedPermanentDeletion() {
    if (selectedDeletedMemoryIds.size === 0) return;
    setError(undefined);
    setActiveDialog('PERMANENTLY_DELETE_MEMORIES');
  }
  async function permanentlyDeleteMemories(memoryIds: number[]) {
    if (!selected || memoryIds.length === 0) return;
    setSaving(true);
    setError(undefined);
    try {
      await Promise.all(
        memoryIds.map((memoryId) =>
          api.permanentlyDeleteMemory(session.accessToken, selected.id, memoryId),
        ),
      );
      setSelectedDeletedMemoryIds(new Set());
      setDeletedMemoryToDelete(undefined);
      setActiveDialog('DELETED_MEMORIES');
      setDeletedMemories((current) => current.filter((memory) => !memoryIds.includes(memory.id)));
      void loadDeletedMemories(selected.id, true);
      void loadAlbumSummaries(selected.id, albumPage, true);
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося остаточно видалити спогади. Спробуйте ще раз.');
      await loadDeletedMemories(selected.id, true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {activeDialog === 'DELETED_MEMORIES' && selected && (
        <Dialog title="Видалені спогади" onClose={closeDialog} className="deleted-memories-dialog">
          <div className="deleted-memories-dialog-content">
            {loadingDeleted ? (
              <p className="muted">Завантажуємо видалені спогади…</p>
            ) : (
              <DeletedMemoriesBucket
                memories={deletedMemories}
                selectedIds={selectedDeletedMemoryIds}
                busy={saving}
                onToggle={toggleDeletedMemorySelection}
                onRestore={(memoryId) => void restoreDeletedMemories([memoryId])}
                onRestoreSelected={() => void restoreDeletedMemories([...selectedDeletedMemoryIds])}
                onDelete={requestPermanentDeletion}
                onDeleteSelected={requestSelectedPermanentDeletion}
              />
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
          </div>
        </Dialog>
      )}
      {activeDialog === 'PERMANENTLY_DELETE_MEMORY' && deletedMemoryToDelete && (
        <Dialog title="Видалити назавжди" onClose={closeDialog}>
          <div className="dialog-form">
            <p>
              Назавжди видалити спогад <strong>«{deletedMemoryToDelete.title}»</strong>?
            </p>
            <p className="muted">
              Усі прикріплені медіафайли також буде видалено зі сховища. Відновити цей спогад після
              підтвердження неможливо.
            </p>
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
                onClick={() => void permanentlyDeleteMemories([deletedMemoryToDelete.id])}
                disabled={saving}
              >
                {saving ? 'Видаляємо назавжди…' : 'Так, видалити назавжди'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {activeDialog === 'PERMANENTLY_DELETE_MEMORIES' && (
        <Dialog title="Видалити вибрані назавжди" onClose={closeDialog}>
          <div className="dialog-form">
            <p>
              Назавжди видалити вибрані спогади: <strong>{selectedDeletedMemoryIds.size}</strong>?
            </p>
            <p className="muted">
              Усі їхні медіафайли також буде видалено зі сховища. Цю дію неможливо скасувати.
            </p>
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
                onClick={() => void permanentlyDeleteMemories([...selectedDeletedMemoryIds])}
                disabled={saving}
              >
                {saving ? 'Видаляємо назавжди…' : 'Так, видалити вибрані'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
