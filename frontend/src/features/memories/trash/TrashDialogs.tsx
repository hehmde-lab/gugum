import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { api, DeletedPage } from '../../../api';
import { DialogProps } from '../dialogs';
import { isAccessFailure } from '../useBrowseCache';
import { DeletedMemoriesBucket } from './DeletedMemoriesBucket';
import { Dialog } from '../../../shared/Dialog';
import { applyTrashAction, TrashEntry } from './applyTrashAction';
import { useTrashPage } from './useTrashPage';

type Confirmation = { entries: TrashEntry[]; title?: string };

function snapshot(rows: { id: number; deletedAt: string }[]) {
  return new Map(rows.map(({ id, deletedAt }) => [id, deletedAt]));
}

export function TrashDialogs({
  closeDialog,
  setActiveDialog,
  handleRequestError,
  collectionId,
  session,
  adjustAlbumCounts,
  revalidateVisibleData,
}: DialogProps & {
  collectionId: number;
  adjustAlbumCounts: (changes: Map<number, number>) => void;
  revalidateVisibleData: (collectionId: number) => void;
}) {
  const [selected, setSelected] = useState(new Map<number, string>());
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const [progress, setProgress] = useState<string>();
  const [error, setError] = useState<string>();
  const pending = useRef<AbortController>();
  const denied = useCallback(
    (reason: unknown) => {
      setActiveDialog(undefined);
      handleRequestError(reason, 'Немає доступу до видалених спогадів.');
    },
    [handleRequestError, setActiveDialog],
  );
  const pruneStale = useCallback(({ items }: DeletedPage) => {
    setSelected((previous) => {
      if (!previous.size) return previous;
      const next = new Map(previous);
      for (const { id, deletedAt } of items) if (next.get(id) !== deletedAt) next.delete(id);
      return next;
    });
  }, []);
  const page = useTrashPage(session, collectionId, denied, pruneStale);
  useLayoutEffect(() => () => pending.current?.abort(), []);

  async function run(action: 'select' | 'restore' | 'purge', entries: TrashEntry[] = []) {
    if (pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setError(undefined);
    try {
      if (action === 'select') {
        setProgress('Вибираємо всі спогади…');
        const all = await api.listDeletedSelection(session, collectionId, request.signal);
        if (request.signal.aborted) return;
        const next = snapshot(all);
        setSelected(next);
        if (
          all.length !== page.data?.totalItems ||
          page.data.items.some((m) => next.get(m.id) !== m.deletedAt)
        )
          page.navigate();
        return;
      }
      const verb = action === 'restore' ? 'Відновлено' : 'Видалено назавжди';
      const report = (count: number) => setProgress(`${verb}: ${count} із ${entries.length}`);
      setConfirmation(undefined);
      report(0);
      const { completed, unavailable, counts, error } = await applyTrashAction(
        action,
        session,
        collectionId,
        entries,
        request.signal,
        report,
      );
      if (request.signal.aborted) return;
      let remaining = [...selected].filter(([id]) => !completed.has(id) && !unavailable.has(id));
      if (error && remaining.length) {
        // A lost response may hide a successful write. A refresh may only narrow the selection.
        try {
          const current = snapshot(
            await api.listDeletedSelection(session, collectionId, request.signal),
          );
          remaining = remaining.filter(([id, at]) => current.get(id) === at);
        } catch (reason) {
          if (isAccessFailure(reason)) throw reason;
        }
        if (request.signal.aborted) return;
      }
      setSelected(new Map(remaining));
      if (error) setError(`${verb}: ${completed.size} із ${entries.length}. ${error}`);
      if (action === 'restore') {
        adjustAlbumCounts(counts);
        revalidateVisibleData(collectionId);
      }
      page.navigate();
    } catch (reason) {
      if (request.signal.aborted) return;
      if (isAccessFailure(reason)) denied(reason);
      else setError('Не вдалося виконати дію. Спробуйте ще раз.');
    } finally {
      pending.current = undefined;
      setProgress(undefined);
    }
  }

  if (confirmation)
    return (
      <ConfirmPurge
        target={confirmation}
        cancel={() => setConfirmation(undefined)}
        confirm={() => void run('purge', confirmation.entries)}
      />
    );

  return (
    <Dialog
      title="Видалені спогади"
      onClose={progress ? undefined : closeDialog}
      className="deleted-memories-dialog"
    >
      <div className="deleted-memories-dialog-content">
        {progress && (
          <p role="status" className="trash-progress">
            {progress}
          </p>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {page.loading ? (
          <p className="muted">Завантажуємо видалені спогади…</p>
        ) : page.data ? (
          <DeletedMemoriesBucket
            page={page.data}
            selected={selected}
            busy={!!progress}
            onPage={page.navigate}
            onSelect={setSelected}
            onSelectAll={() => void run('select')}
            onRestore={(entries) => void run('restore', entries)}
            onDelete={(entries, title) => setConfirmation({ entries, title })}
          />
        ) : (
          <div>
            <p role="alert">Не вдалося завантажити видалені спогади.</p>
            <button type="button" onClick={() => page.navigate()}>
              Спробувати ще раз
            </button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

function ConfirmPurge({
  target,
  cancel,
  confirm,
}: {
  target: Confirmation;
  cancel: () => void;
  confirm: () => void;
}) {
  return (
    <Dialog
      title={target.title === undefined ? 'Видалити вибрані назавжди' : 'Видалити назавжди'}
      onClose={cancel}
    >
      <div className="dialog-form">
        {target.title === undefined ? (
          <p>
            Назавжди видалити вибрані спогади: <strong>{target.entries.length}</strong>?
          </p>
        ) : (
          <p>
            Назавжди видалити спогад <strong>«{target.title}»</strong>?
          </p>
        )}
        <p className="muted">
          Усі прикріплені медіафайли також буде видалено зі сховища. Цю дію неможливо скасувати.
        </p>
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={cancel}>
            Скасувати
          </button>
          <button type="button" className="danger-button" onClick={confirm}>
            {target.title === undefined ? 'Так, видалити вибрані' : 'Так, видалити назавжди'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
