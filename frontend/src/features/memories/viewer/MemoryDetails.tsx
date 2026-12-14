import { useEffect, useRef, useState } from 'react';
import { Memory } from '../../../api';
import { formatDate } from '../../../shared/format';

type DetailsProps = {
  memory: Memory;
  canEdit: boolean;
  albumName?: string;
  onUpdate: (title: string, description: string) => Promise<void>;
};
export function MemoryDetails({ memory, canEdit, albumName, onUpdate }: DetailsProps) {
  // Edits belong to this memory. Fresh detail responses may replace only untouched fields.
  const [draftTitle, setTitle] = useState<string>();
  const [draftDescription, setDescription] = useState<string>();
  const title = draftTitle ?? memory.title;
  const description = draftDescription ?? memory.description ?? '';

  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState<string>();
  const descriptionInput = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    resizeDescription();
  }, [description]);
  function resizeDescription(element = descriptionInput.current) {
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${element.scrollHeight}px`;
  }
  const saveDetails = async () => {
    if (!canEdit || (title === memory.title && description === (memory.description ?? ''))) return;
    if (!title.trim()) {
      setDetailsError('Назва спогаду не може бути порожньою.');
      return;
    }
    setSavingDetails(true);
    setDetailsError(undefined);
    try {
      await onUpdate(title, description);
      setTitle(undefined);
      setDescription(undefined);
    } catch (reason) {
      setDetailsError(reason instanceof Error ? reason.message : 'Не вдалося оновити спогад.');
    } finally {
      setSavingDetails(false);
    }
  };
  return (
    <>
      <p className="eyebrow">Спогад</p>
      {canEdit ? (
        <input
          className="memory-viewer-title-input"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={() => void saveDetails()}
          maxLength={255}
          required
          disabled={savingDetails}
          aria-label="Назва спогаду"
        />
      ) : (
        <h2>{memory.title}</h2>
      )}
      <p className="memory-viewer-date">
        {formatDate(memory.createdAt)} · {memory.createdByEmail}
      </p>
      {albumName && <p className="memory-viewer-album">Альбом: {albumName}</p>}
      {canEdit ? (
        <textarea
          ref={descriptionInput}
          className="memory-viewer-note memory-viewer-description-input"
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
            resizeDescription(event.currentTarget);
          }}
          onBlur={() => void saveDetails()}
          maxLength={4000}
          rows={4}
          placeholder="Напишіть теплий спогад…"
          disabled={savingDetails}
          aria-label="Опис спогаду"
        />
      ) : (
        memory.description && (
          <p className="memory-viewer-note memory-viewer-description">{memory.description}</p>
        )
      )}
      {canEdit && (
        <p className="memory-viewer-save-status" aria-live="polite">
          {detailsError ??
            (savingDetails ? 'Зберігаємо зміни…' : 'Зміни зберігаються після переходу з поля.')}
        </p>
      )}
    </>
  );
}
