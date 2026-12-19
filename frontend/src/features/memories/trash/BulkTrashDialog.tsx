import { ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { ApiError, Session } from '../../../api';
import { Dialog } from '../../../shared/Dialog';
import { isAccessFailure } from '../useBrowseCache';
import { trashMemories } from './trashApi';

export function BulkTrashDialog({
  collectionId,
  session,
  selectedIds,
  onClose,
  onTrashed,
  onDenied,
  children,
}: {
  collectionId: number;
  session: Session;
  selectedIds: Set<number>;
  onClose: () => void;
  onTrashed: (ids: Set<number>) => void;
  onDenied: (reason: unknown) => void;
  children: ReactNode;
}) {
  const pending = useRef<AbortController>();
  const [progress, setProgress] = useState<number>();
  const [error, setError] = useState<string>();
  const busy = progress !== undefined;
  useLayoutEffect(() => () => pending.current?.abort(), []);

  async function moveToTrash() {
    if (pending.current || !selectedIds.size) return;
    const request = new AbortController();
    pending.current = request;
    const ids = [...selectedIds];
    let moved = 0;
    setError(undefined);
    setProgress(0);
    try {
      await trashMemories(session, collectionId, ids, request.signal, (count) => {
        moved = count;
        setProgress(moved);
      });
    } catch (reason) {
      if (request.signal.aborted) return;
      if (isAccessFailure(reason)) {
        onDenied(reason);
        return;
      }
      if (moved) onTrashed(new Set(ids.slice(0, moved)));
      const message =
        reason instanceof ApiError ? reason.message : 'Перевірте з’єднання. Спробуйте ще раз.';
      setError(`Підтверджено переміщення ${moved} із ${ids.length} спогадів. ${message}`);
      return;
    } finally {
      pending.current = undefined;
      setProgress(undefined);
    }
    if (request.signal.aborted) return;
    onTrashed(selectedIds);
    onClose();
  }

  return (
    <Dialog title="Перемістити вибрані у видалені" onClose={busy ? undefined : onClose}>
      <div className="dialog-form">
        {busy ? (
          <p role="status">
            Переміщено спогадів: {progress} із {selectedIds.size}
          </p>
        ) : (
          <p>
            Перемістити вибрані спогади: <strong>{selectedIds.size}</strong>?
          </p>
        )}
        <p className="muted">
          Вони зникнуть зі звичайного перегляду. Їх можна буде відновити протягом 7 днів, після чого
          спогади та медіафайли будуть видалені назавжди.
        </p>
        {children}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={onClose} disabled={busy}>
            Скасувати
          </button>
          <button
            type="button"
            className="danger-button"
            onClick={() => void moveToTrash()}
            disabled={busy || !selectedIds.size}
          >
            {busy ? 'Переміщуємо…' : 'Так, перемістити вибрані'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
