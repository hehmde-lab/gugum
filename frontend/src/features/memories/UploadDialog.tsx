import { FormEvent, useEffect, useRef, useState } from 'react';
import { api, Album, ApiError } from '../../api';
import { DialogProps } from './dialogs';
import { isMedia, MediaPicker, MediaSelection } from './MediaPicker';
import { Dialog } from '../../shared/Dialog';
import { uploadBatch, UploadBatch } from './uploadBatch';

type UploadDialogProps = DialogProps & {
  albums: Album[];
  loadAlbums: (collectionId: number) => Promise<Album[]>;
  revalidateVisibleData: (collectionId: number) => void;
  loadMemories: (collectionId: number, preserveError?: boolean) => Promise<void>;
  showSavedMemories: (id: number) => void;
  memoryAlbumChoice: number | 'NEW';
  setMemoryAlbumChoice: (id: number | 'NEW') => void;
};

function useUploadForm(props: UploadDialogProps) {
  const { selected, session, saving, setError, memoryAlbumChoice, setMemoryAlbumChoice } = props;
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selection, setSelection] = useState<MediaSelection>({});
  const { files, scanning } = selection;
  const [skipped, setSkipped] = useState<{ expired: string[]; rejected: string[] }>();
  const blocked = saving || scanning || files?.length === 0 || !!skipped;
  const [newAlbumName, setNewAlbumName] = useState('');
  const batch = useRef<UploadBatch>();
  const createdAlbum = useRef<{ name: string; id: number }>();
  const active = useRef<AbortController>();
  const [completed, setCompleted] = useState<number>();
  const [paused, setPaused] = useState(false);
  useEffect(() => () => active.current?.abort(), []);
  function pauseUpload() {
    active.current?.abort();
    setPaused(true);
  }
  function reset() {
    batch.current = undefined;
    createdAlbum.current = undefined;
    setSkipped(undefined);
    setCompleted(undefined);
    setPaused(false);
    setTitle('');
    setDescription('');
    setSelection({});
    setNewAlbumName('');
  }
  function cancelUpload() {
    if (active.current) return;
    reset();
    props.closeDialog();
  }

  async function createMemory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected?.canContribute || blocked || active.current) return;
    if (!title.trim() || (memoryAlbumChoice === 'NEW' && !newAlbumName.trim())) {
      setError('Вкажіть назву спогаду й альбому.');
      return;
    }
    if (files?.some((file) => !isMedia(file))) {
      setError('До спогаду можна додавати лише зображення та відео.');
      return;
    }
    const empty = files?.find((file) => !file.size);
    if (empty) {
      setError(`Файл «${empty.name}» порожній. Оберіть непорожні файли.`);
      return;
    }
    const request = new AbortController();
    setPaused(false);
    active.current = request;
    props.setSaving(true);
    setError(undefined);
    let albumId = memoryAlbumChoice;
    try {
      if (albumId === 'NEW') {
        if (createdAlbum.current?.name !== newAlbumName) {
          const album = await api.createAlbum(session, selected.id, newAlbumName, '');
          createdAlbum.current = { id: album.id, name: newAlbumName };
        }
        albumId = createdAlbum.current.id;
      }
      if (request.signal.aborted) return;

      let result;
      if (!files) {
        await api.createMemory(
          session.accessToken,
          selected.id,
          title,
          description || undefined,
          albumId,
        );
      } else {
        batch.current ??= { items: files.map((file) => ({ file })) };
        setCompleted((current) => current ?? 0);
        result = await uploadBatch(
          batch.current,
          session,
          selected.id,
          { title, description: description || undefined, albumId },
          request.signal,
          setCompleted,
        );
      }
      if (request.signal.aborted) return;
      if (result && (result.rejected.length || result.expired.length)) {
        setSkipped(result);
      } else {
        reset();
        setMemoryAlbumChoice('NEW');
        props.setActiveDialog(undefined);
      }
      if (!result || result.completed) props.showSavedMemories(albumId);
      props.revalidateVisibleData(selected.id);
      try {
        await props.loadAlbums(selected.id);
      } catch (reason) {
        if (!request.signal.aborted || (reason instanceof ApiError && reason.sessionInvalid))
          props.handleRequestError(reason, 'Спогади збережено, але не вдалося оновити альбоми.');
      }
    } catch (reason) {
      if (!request.signal.aborted || (reason instanceof ApiError && reason.sessionInvalid)) {
        const denied =
          reason instanceof ApiError &&
          (reason.sessionInvalid || reason.status === 403 || reason.status === 401);
        if (!denied && albumId !== 'NEW' && batch.current?.items.some((item) => item.complete))
          props.showSavedMemories(albumId);
        props.handleRequestError(
          reason instanceof ApiError ? reason : undefined,
          'Не вдалося зберегти спогад. Перевірте з’єднання й спробуйте ще раз.',
        );
        if (!denied) await props.loadMemories(selected.id, true);
      }
    } finally {
      active.current = undefined;
      props.setSaving(false);
    }
  }
  return {
    title,
    setTitle,
    description,
    setDescription,
    newAlbumName,
    setNewAlbumName,
    selection,
    setSelection,
    createMemory,
    cancelUpload,
    pauseUpload,
    paused,
    completed,
    skipped,
    blocked,
  };
}

export function UploadDialog(props: UploadDialogProps) {
  const { selected, saving, memoryAlbumChoice, setMemoryAlbumChoice, setError } = props;
  const {
    title,
    setTitle,
    description,
    setDescription,
    newAlbumName,
    setNewAlbumName,
    selection,
    setSelection,
    createMemory,
    cancelUpload,
    pauseUpload,
    paused,
    completed,
    skipped,
    blocked,
  } = useUploadForm(props);
  const { files } = selection;
  const locked = saving || completed !== undefined;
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
            disabled={locked}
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
              disabled={locked}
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
            disabled={locked}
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
            disabled={locked}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={4000}
            rows={4}
          />
        </label>
        <MediaPicker
          selection={selection}
          saving={locked}
          setSelection={setSelection}
          clearError={() => setError(undefined)}
        />
        {files && completed !== undefined && (
          <p role="status">
            Завантажено файлів: {completed} з {files.length}.
            {paused &&
              (saving
                ? ' Призупиняємо…'
                : ' Призупинено. Залиште це вікно відкритим, щоб продовжити.')}
          </p>
        )}
        {skipped && (
          <p className="form-error" role="alert">
            {skipped.rejected.length > 0 &&
              `Перевірте розмір і формат файлів: ${skipped.rejected.join(', ')}. `}
            {skipped.expired.length > 0 &&
              `Термін завантаження минув. Закрийте вікно й виберіть знову лише ці файли: ${skipped.expired.join(', ')}.`}
          </p>
        )}
        {props.error && (
          <p className="form-error" role="alert">
            {props.error}
          </p>
        )}
        <div className="dialog-actions">
          {saving && completed !== undefined ? (
            <button type="button" className="secondary" onClick={pauseUpload} disabled={paused}>
              Призупинити
            </button>
          ) : (
            <button type="button" className="secondary" onClick={cancelUpload} disabled={saving}>
              {completed !== undefined ? 'Закрити' : 'Скасувати'}
            </button>
          )}
          {!skipped && (
            <button type="submit" disabled={blocked}>
              {saving
                ? 'Завантажуємо медіа…'
                : completed !== undefined
                  ? 'Продовжити завантаження'
                  : files && files.length > 1
                    ? 'Зберегти спогади'
                    : 'Зберегти спогад'}
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
