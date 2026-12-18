import { ChangeEvent, FormEvent, useState } from 'react';
import { api, Album } from '../../api';
import { DialogProps } from './dialogs';
import { MediaUploadIcon } from './icons';
import { Dialog } from '../../shared/Dialog';

function isMedia(file: File) {
  return file.type.startsWith('image/') || file.type.startsWith('video/');
}

function MediaPicker({
  files,
  disabled,
  onSelect,
}: {
  files?: File[];
  disabled: boolean;
  onSelect: (files?: File[]) => void;
}) {
  function selectFiles(event: ChangeEvent<HTMLInputElement>, folder: boolean) {
    const chosen = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (folder) onSelect(chosen.filter((file) => file.size > 0 && isMedia(file)));
    else if (chosen.length) onSelect(chosen);
  }

  return (
    <div className="media-upload-field">
      <div className="media-upload-summary" role="status">
        <span className="media-upload-icon">
          <MediaUploadIcon />
        </span>
        <div className="media-upload-copy">
          {files?.length ? (
            <>
              <strong>Вибрано файлів: {files.length}</strong>
              <small>
                {files
                  .slice(0, 2)
                  .map((file) => file.name)
                  .join(' · ')}
                {files.length > 2 && ` та ще ${files.length - 2}`}
              </small>
            </>
          ) : (
            <>
              <strong>Фото й відео</strong>
              <small>Кожен файл, зокрема з підпапок, стане окремим спогадом.</small>
            </>
          )}
        </div>
      </div>
      <div className="media-upload-actions">
        <label className="media-upload-action">
          Обрати файли
          <input
            className="media-upload-native-input"
            type="file"
            accept="image/*,video/*"
            multiple
            disabled={disabled}
            onChange={(event) => selectFiles(event, false)}
          />
        </label>
        <label className="media-upload-action">
          Обрати папку
          <input
            className="media-upload-native-input"
            type="file"
            {...{ webkitdirectory: '' }}
            multiple
            disabled={disabled}
            onChange={(event) => selectFiles(event, true)}
          />
        </label>
        {files && (
          <button
            type="button"
            className="secondary"
            disabled={disabled}
            onClick={() => onSelect()}
          >
            Очистити вибір
          </button>
        )}
      </div>
      {files?.length === 0 && (
        <p role="alert" className="form-error">
          У папці немає підтримуваних фото чи відео.
        </p>
      )}
    </div>
  );
}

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
  const [files, setFiles] = useState<File[]>();
  const [newAlbumName, setNewAlbumName] = useState('');
  function cancelUpload() {
    setFiles(undefined);
    props.closeDialog();
  }

  async function createMemory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || files?.length === 0) return;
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
      setFiles(undefined);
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
          files={files}
          disabled={saving}
          onSelect={(selection) => {
            setError(undefined);
            setFiles(selection);
          }}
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
          <button type="submit" disabled={saving || files?.length === 0}>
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
