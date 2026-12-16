import { FormEvent, useRef, useState } from 'react';
import { api, Album } from '../../api';
import { DialogProps } from './dialogs';
import { MediaUploadIcon } from './icons';
import { Dialog } from '../../shared/Dialog';

async function mapWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  operation: (item: T) => Promise<void>,
) {
  let nextIndex = 0;
  let failed = false;
  const worker = async () => {
    while (!failed) {
      const itemIndex = nextIndex++;
      if (itemIndex >= items.length) return;
      try {
        await operation(items[itemIndex]);
      } catch (reason) {
        failed = true;
        throw reason;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
}

export function UploadDialog({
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
  albums,
  loadAlbums,
  revalidateVisibleData,
  loadMemories,
  setSelectedAlbumId,
  memoryAlbumChoice,
  setMemoryAlbumChoice,
}: DialogProps & {
  albums: Album[];
  loadAlbums: (collectionId: number) => Promise<Album[]>;
  revalidateVisibleData: (collectionId: number) => void;
  loadMemories: (collectionId: number, preserveError?: boolean) => Promise<void>;
  setSelectedAlbumId: (id: number) => void;
  memoryAlbumChoice: number | 'NEW';
  setMemoryAlbumChoice: (id: number | 'NEW') => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const [newAlbumName, setNewAlbumName] = useState('');
  async function createMemory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    if (files.some((file) => !file.type.startsWith('image/') && !file.type.startsWith('video/'))) {
      setError('До спогаду можна додавати лише зображення та відео.');
      return;
    }
    setSaving(true);
    setError(undefined);
    try {
      let albumId: number;
      if (memoryAlbumChoice === 'NEW') {
        const album = await api.createAlbum(session.accessToken, selected.id, newAlbumName, '');
        albumId = album.id;
        setSelectedAlbumId(album.id);
      } else {
        albumId = memoryAlbumChoice;
      }

      if (files.length === 0) {
        await api.createMemory(
          session.accessToken,
          selected.id,
          title,
          description || undefined,
          albumId,
        );
      } else {
        await mapWithConcurrency(files, 3, async (file) => {
          const memory = await api.createMemory(
            session.accessToken,
            selected.id,
            title,
            description || undefined,
            albumId,
          );
          const upload = await api.createUpload(session.accessToken, selected.id, memory.id, file);
          await api.uploadFile(session.accessToken, selected.id, memory.id, upload.assetId, file);
          await api.completeUpload(session.accessToken, selected.id, memory.id, upload.assetId);
        });
      }
      setTitle('');
      setDescription('');
      setFiles([]);
      setMemoryAlbumChoice('NEW');
      setNewAlbumName('');
      if (fileInput.current) fileInput.current.value = '';
      await loadAlbums(selected.id);
      revalidateVisibleData(selected.id);
      setActiveDialog(undefined);
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося зберегти спогад.');
      await loadMemories(selected.id, true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {activeDialog === 'MEMORY' && selected && (
        <Dialog title="Новий спогад" onClose={closeDialog}>
          <form onSubmit={createMemory} className="form-stack dialog-form">
            <p className="muted">
              Спогад буде додано до колекції «{selected.name}». Оберіть наявний альбом або створіть
              новий.
            </p>
            <label>
              Альбом
              <select
                value={memoryAlbumChoice}
                onChange={(event) =>
                  setMemoryAlbumChoice(
                    event.target.value === 'NEW' ? 'NEW' : Number(event.target.value),
                  )
                }
              >
                <option value="NEW">Створити новий альбом</option>
                {albums.map((album) => (
                  <option key={album.id} value={album.id}>
                    {album.name}
                  </option>
                ))}
              </select>
            </label>
            {memoryAlbumChoice === 'NEW' && (
              <label>
                Назва нового альбому
                <input
                  value={newAlbumName}
                  onChange={(event) => setNewAlbumName(event.target.value)}
                  required
                  maxLength={255}
                  autoFocus
                />
              </label>
            )}
            <label>
              Назва спогаду
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                required
                maxLength={255}
                autoFocus={memoryAlbumChoice !== 'NEW'}
              />
            </label>
            <label>
              Опис (необов’язково)
              <textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={4000}
                rows={4}
              />
            </label>
            <label
              className={files.length > 0 ? 'media-upload-field has-files' : 'media-upload-field'}
            >
              <span className="media-upload-label">Зображення або відео</span>
              <span className="media-upload-dropzone">
                <span className="media-upload-icon">
                  <MediaUploadIcon />
                </span>
                <span className="media-upload-copy">
                  <strong>
                    {files.length > 0 ? `Вибрано файлів: ${files.length}` : 'Оберіть медіафайли'}
                  </strong>
                  <small>
                    {files.length > 0
                      ? files
                          .slice(0, 2)
                          .map((file) => file.name)
                          .join(' · ') + (files.length > 2 ? ` та ще ${files.length - 2}` : '')
                      : 'Фото й відео — можна вибрати кілька'}
                  </small>
                </span>
                <span className="media-upload-action">Обрати</span>
              </span>
              <input
                ref={fileInput}
                className="media-upload-native-input"
                type="file"
                accept="image/*,video/*"
                multiple
                onChange={(event) => setFiles(Array.from(event.target.files ?? []))}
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
                {saving
                  ? 'Завантажуємо медіа…'
                  : files.length > 1
                    ? 'Зберегти спогади'
                    : 'Зберегти спогад'}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
