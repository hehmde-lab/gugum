import { ChangeEvent, Dispatch, SetStateAction, useState } from 'react';
import { readDroppedMedia } from './droppedMedia';
import { MediaUploadIcon } from './icons';
import { mediaType } from '../../shared/mediaType';

export type MediaSelection = {
  // No selection allows a text-only memory. An empty selection blocks accidental submission.
  files?: File[];
  scanning?: boolean;
  notice?: string;
};

export function isMedia(file: File) {
  const type = mediaType(file);
  return type.startsWith('image/') || type.startsWith('video/');
}

function isFileDrag(transfer: DataTransfer) {
  return !transfer.types?.length || transfer.types.includes('Files');
}

const systemMetadata = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

function appendMedia(previous: File[] = [], chosen: File[], folder: boolean): MediaSelection {
  const media = chosen.filter((file) => {
    // AppleDouble sidecars inherit the original file's media extension and MIME type.
    if (file.name.startsWith('._') || systemMetadata.has(file.name.toLowerCase())) return false;
    return !folder || (file.size > 0 && isMedia(file));
  });
  if (!media.length) {
    const notice = folder
      ? 'У папці немає підтримуваних фото чи відео.'
      : 'Серед вибраних файлів немає підтримуваних фото чи відео.';
    return { files: previous, notice };
  }

  return { files: [...previous.filter(isMedia), ...media] };
}

export function MediaPicker({
  selection,
  saving,
  setSelection,
  clearError,
}: {
  selection: MediaSelection;
  saving: boolean;
  setSelection: Dispatch<SetStateAction<MediaSelection>>;
  clearError: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const { files } = selection;
  const disabled = saving || selection.scanning;

  function selectFiles(event: ChangeEvent<HTMLInputElement>, folder: boolean) {
    const chosen = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (disabled || (!folder && !chosen.length)) return;
    clearError();
    setSelection(appendMedia(files, chosen, folder));
  }

  async function addDrop(transfer: DataTransfer) {
    clearError();
    const pending = { files: files ?? [], scanning: true };
    setSelection(pending);
    let result: MediaSelection;
    try {
      result = appendMedia(files, await readDroppedMedia(transfer), true);
    } catch {
      result = { files: pending.files, notice: 'Не вдалося прочитати папки. Спробуйте ще раз.' };
    }
    // Clearing or closing the dialog invalidates a scan still in progress.
    setSelection((current) => (current === pending ? result : current));
  }

  return (
    <div
      role="group"
      aria-label="Фото й відео"
      className={dragging ? 'media-upload-field receiving-drop' : 'media-upload-field'}
      onDragOver={(event) => {
        event.preventDefault();
        const accept = !disabled && isFileDrag(event.dataTransfer);
        event.dataTransfer.dropEffect = accept ? 'copy' : 'none';
        setDragging(accept);
      }}
      onDragLeave={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && event.currentTarget.contains(next)) return;
        setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (!disabled && isFileDrag(event.dataTransfer)) void addDrop(event.dataTransfer);
      }}
    >
      <div className="media-upload-summary" role="status">
        <span className="media-upload-icon">
          <MediaUploadIcon />
        </span>
        <div className="media-upload-copy">
          {selection.scanning ? (
            <strong>Читаємо папки…</strong>
          ) : files?.length ? (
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
              <small>
                Перетягніть сюди одну або кілька папок. Перед завантаженням перевіримо файли на
                повтори.
              </small>
            </>
          )}
        </div>
      </div>
      <div className="media-upload-actions">
        <label className="media-upload-action">
          {files?.length ? 'Додати файли' : 'Обрати файли'}
          <input
            className="media-upload-native-input"
            type="file"
            accept="image/*,video/*,.heic,.heif,.mov,.mp4,.m4v"
            multiple
            disabled={disabled}
            onChange={(event) => selectFiles(event, false)}
          />
        </label>
        <label className="media-upload-action">
          {files?.length ? 'Додати папку' : 'Обрати папку'}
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
            disabled={saving}
            onClick={() => {
              clearError();
              setSelection({});
            }}
          >
            Очистити вибір
          </button>
        )}
      </div>
      {selection.notice && (
        <p role="alert" className="form-error">
          {selection.notice}
        </p>
      )}
    </div>
  );
}
