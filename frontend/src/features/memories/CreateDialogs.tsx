import { FormEvent, useState } from 'react';
import { api, Album } from '../../api';
import { DialogProps } from './dialogs';
import { Dialog } from '../../shared/Dialog';

export function CreateDialogs({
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
  loadCollections,
  setSelectedCollectionId,
  clearAlbumCache,
  loadAlbums,
  loadAlbumSummaries,
  albumPage,
}: DialogProps & {
  loadCollections: () => Promise<void>;
  setSelectedCollectionId: (id: number) => void;
  clearAlbumCache: () => void;
  loadAlbums: (collectionId: number) => Promise<Album[]>;
  loadAlbumSummaries: (
    collectionId: number,
    page: number,
    preserveError?: boolean,
  ) => Promise<void>;
  albumPage: number;
}) {
  const [standaloneAlbumName, setStandaloneAlbumName] = useState('');
  const [newCollectionName, setNewCollectionName] = useState('');
  const [newCollectionDescription, setNewCollectionDescription] = useState('');
  async function createCollection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(undefined);
    try {
      const created = await api.createCollection(
        session.accessToken,
        newCollectionName,
        newCollectionDescription,
      );
      await loadCollections();
      setSelectedCollectionId(created.id);
      setNewCollectionName('');
      setNewCollectionDescription('');
      setActiveDialog(undefined);
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося створити колекцію.');
    } finally {
      setSaving(false);
    }
  }
  async function createStandaloneAlbum(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || selected.phone) return;
    setSaving(true);
    setError(undefined);
    try {
      await api.createAlbum(session, selected.id, standaloneAlbumName, '');
      clearAlbumCache();
      setStandaloneAlbumName('');
      await loadAlbums(selected.id);
      await loadAlbumSummaries(selected.id, albumPage, true);
      setActiveDialog(undefined);
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося створити альбом.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {activeDialog === 'ALBUM' && selected && !selected.phone && (
        <Dialog title="Новий альбом" onClose={closeDialog}>
          <form onSubmit={createStandaloneAlbum} className="form-stack dialog-form">
            <p className="muted">
              Створіть порожній альбом у колекції «{selected.name}». Додати до нього спогади можна
              пізніше.
            </p>
            <label>
              Назва альбому
              <input
                value={standaloneAlbumName}
                onChange={(event) => setStandaloneAlbumName(event.target.value)}
                required
                maxLength={255}
                autoFocus
              />
            </label>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <button type="button" className="secondary" onClick={closeDialog}>
                Скасувати
              </button>
              <button type="submit" disabled={saving}>
                {saving ? 'Створюємо…' : 'Створити альбом'}
              </button>
            </div>
          </form>
        </Dialog>
      )}
      {activeDialog === 'COLLECTION' && (
        <Dialog title="Нова колекція" onClose={closeDialog}>
          <form onSubmit={createCollection} className="form-stack dialog-form">
            <p className="muted">
              Створіть окремий простір для приватних або тематичних спогадів. Ви зможете налаштувати
              доступ після створення.
            </p>
            <label>
              Назва
              <input
                value={newCollectionName}
                onChange={(event) => setNewCollectionName(event.target.value)}
                required
                maxLength={255}
                autoFocus
              />
            </label>
            <label>
              Опис
              <textarea
                value={newCollectionDescription}
                onChange={(event) => setNewCollectionDescription(event.target.value)}
                maxLength={1000}
                rows={3}
              />
            </label>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <button type="button" className="secondary" onClick={closeDialog}>
                Скасувати
              </button>
              <button type="submit" disabled={saving}>
                {saving ? 'Створюємо…' : 'Створити колекцію'}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
