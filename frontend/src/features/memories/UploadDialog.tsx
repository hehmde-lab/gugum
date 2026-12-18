import { FormEvent, useState } from 'react';
import { api, Album } from '../../api';
import { DialogProps } from './dialogs';
import { isMedia, MediaPicker, MediaSelection } from './MediaPicker';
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

type UploadDialogProps = DialogProps & {
  albums: Album[];
  loadAlbums: (collectionId: number) => Promise<Album[]>;
  revalidateVisibleData: (collectionId: number) => void;
  loadMemories: (collectionId: number, preserveError?: boolean) => Promise<void>;
  setSelectedAlbumId: (id: number) => void;
  memoryAlbumChoice: number | 'NEW';
  setMemoryAlbumChoice: (id: number | 'NEW') => void;
};

export function UploadDialog(props: UploadDialogProps) {
  const { selected, session, saving, setError, memoryAlbumChoice, setMemoryAlbumChoice } = props;
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selection, setSelection] = useState<MediaSelection>({});
  const { files, scanning } = selection;
  const blocked = saving || scanning || files?.length === 0;
  const [newAlbumName, setNewAlbumName] = useState('');
  function cancelUpload() {
    setSelection({});
    props.closeDialog();
  }

  async function createMemory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || blocked) return;
    if (files?.some((file) => !isMedia(file))) {
      setError('До спогаду можна додавати лише зображення та відео.');
      return;
    }
    props.setSaving(true);
    setError(undefined);
    try {
      let albumId: number;
      if (memoryAlbumChoice === 'NEW') {
        const album = await api.createAlbum(session.accessToken, selected.id, newAlbumName, '');
        albumId = album.id;
        props.setSelectedAlbumId(album.id);
      } else {
        albumId = memoryAlbumChoice;
      }

      const addMemory = () =>
        api.createMemory(
          session.accessToken,
          selected.id,
          title,
          description || undefined,
          albumId,
        );
      if (!files) {
        await addMemory();
      } else {
        await mapWithConcurrency(files, 3, async (file) => {
          const memory = await addMemory();
          const upload = await api.createUpload(session.accessToken, selected.id, memory.id, file);
          await api.uploadFile(session.accessToken, selected.id, memory.id, upload.assetId, file);
          await api.completeUpload(session.accessToken, selected.id, memory.id, upload.assetId);
        });
      }
      setTitle('');
      setDescription('');
      setSelection({});
      setMemoryAlbumChoice('NEW');
      setNewAlbumName('');
      await props.loadAlbums(selected.id);
      props.revalidateVisibleData(selected.id);
      props.setActiveDialog(undefined);
    } catch (reason) {
      props.handleRequestError(reason, 'Не вдалося зберегти спогад.');
      await props.loadMemories(selected.id, true);
    } finally {
      props.setSaving(false);
    }
  }

  if (props.activeDialog !== 'MEMORY' || !selected) return null;
  return (
    <Dialog title="Новий спогад" onClose={cancelUpload}>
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
            {props.albums.map((album) => (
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
        <MediaPicker
          selection={selection}
          saving={saving}
          setSelection={setSelection}
          clearError={() => setError(undefined)}
        />
        {props.error && (
          <p className="form-error" role="alert">
            {props.error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={cancelUpload}>
            Скасувати
          </button>
          <button type="submit" disabled={blocked}>
            {saving
              ? 'Завантажуємо медіа…'
              : files && files.length > 1
                ? 'Зберегти спогади'
                : 'Зберегти спогад'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
