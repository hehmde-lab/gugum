import { useAccountName } from '../../../shared/accountNames';
import { useState } from 'react';
import { Asset, Memory } from '../../../api';
import { captureDateTime, formatDate } from '../../../shared/format';
import { capture } from '../capture';

type DetailsProps = {
  memory: Memory;
  activeAsset?: Asset;
  canEdit: boolean;
  albumName?: string;
  onUpdate: (title: string, description: string) => Promise<void>;
};
export function MemoryDetails({ memory, activeAsset, canEdit, albumName, onUpdate }: DetailsProps) {
  const accountName = useAccountName();
  const { capturedAt, unzoned } = capture(memory, activeAsset);
  const mediaDetails = activeAsset && formatMediaDetails(activeAsset);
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
        {capturedAt ? (
          <p className="capture-date">
            Створено{' '}
            <time dateTime={captureDateTime(capturedAt, unzoned)}>
              {formatDate(capturedAt, unzoned)}
            </time>
          </p>
        ) : (
          memory.assets.length > 0 && <p>Дата створення невідома</p>
        )}
        <p>
          Додано <time dateTime={memory.createdAt}>{formatDate(memory.createdAt)}</time> ·{' '}
          {accountName(memory.createdByEmail)}
        </p>
        {mediaDetails && <p>{mediaDetails}</p>}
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

function formatMediaDetails({ width, height, durationMs, cameraMake, cameraModel }: Asset) {
  const make = cameraMake?.trim();
  const model = cameraModel?.trim();
  const camera =
    make && model && model.toLowerCase().startsWith(make.toLowerCase())
      ? model
      : [make, model].filter(Boolean).join(' ');
  return [
    width && height && `${width} × ${height} пікс.`,
    durationMs && `Тривалість ${formatDuration(durationMs)}`,
    camera,
  ]
    .filter(Boolean)
    .join(' · ');
}

function formatDuration(milliseconds: number) {
  if (milliseconds < 1000) return 'менше секунди';
  const totalSeconds = Math.round(milliseconds / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${minutes}:${seconds}`;
}
