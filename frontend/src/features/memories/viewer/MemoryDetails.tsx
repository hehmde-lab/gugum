import { useAccountName } from '../../../shared/accountNames';
import { useState } from 'react';
import { Memory } from '../../../api';
import { formatDate } from '../../../shared/format';

type DetailsProps = {
  memory: Memory;
  canEdit: boolean;
  albumName?: string;
  onUpdate: (title: string, description: string) => Promise<void>;
};
export function MemoryDetails({ memory, canEdit, albumName, onUpdate }: DetailsProps) {
  const accountName = useAccountName();
  // Edits belong to this memory. Fresh detail responses may replace only untouched fields.
  const [draftTitle, setTitle] = useState<string>();
  const [draftDescription, setDescription] = useState<string>();
  const title = draftTitle ?? memory.title;
  const description = draftDescription ?? memory.description ?? '';

  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState<string>();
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
    <div className="memory-viewer-caption">
      <div className="memory-viewer-copy">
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
        <p>
          {accountName(memory.createdByEmail)} ·{' '}
          <time dateTime={memory.createdAt}>{formatDate(memory.createdAt)}</time>
        </p>
        {albumName && <p>{albumName}</p>}
      </div>
      {(canEdit || memory.description) && (
        <div className="memory-viewer-note">
          {canEdit ? (
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              onBlur={() => void saveDetails()}
              maxLength={4000}
              rows={3}
              placeholder="Напишіть теплий спогад…"
              disabled={savingDetails}
              aria-label="Опис спогаду"
            />
          ) : (
            <p>{memory.description}</p>
          )}
        </div>
      )}
      {canEdit && (
        <p className="memory-viewer-save-status" aria-live="polite">
          {detailsError ?? (savingDetails ? 'Зберігаємо зміни…' : '')}
        </p>
      )}
    </div>
  );
}
