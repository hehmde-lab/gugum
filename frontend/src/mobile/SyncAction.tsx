import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PhoneActionProps } from '../shared/PhoneAction';
import { Dialog } from '../shared/Dialog';
import { AssignmentForm, SyncDevices } from './SyncDetails';
import { call } from './transport';

type Assignment = {
  id: string;
  installationId: string;
  revision: number;
  label: string;
  albumId: number;
  enabled: boolean;
  lastImport?: string | null;
  status?: string;
  pending?: number;
};
export type SyncState = {
  collectionId: number;
  localId: string;
  albums: { id: number; name: string }[];
  assignments: Assignment[];
  installations: { id: string; label: string }[];
};
export type Folder = { label: string; sourceId: string };
export type Removal = {
  label: string;
  operation: 'sync.disconnect' | 'sync.removeDevice';
  data: { id: string; revision?: number };
};

export function SyncAction(props: PhoneActionProps) {
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let active = true;
    call<boolean>('sync.available')
      .then((value) => {
        if (active && value === true) setAvailable(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  if (!available) return null;
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="family-access"
        aria-label="Синхронізація"
        title="Синхронізація"
        onClick={() => setOpen(true)}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M6 7a8 8 0 0 1 13 1l2 3m0-6v6h-6M18 17a8 8 0 0 1-13-1l-2-3m0 6v-6h6" />
        </svg>
        <span>Синхронізація</span>
      </button>
      {open &&
        createPortal(
          <SyncDialog
            {...props}
            close={() => {
              setOpen(false);
              trigger.current?.focus();
            }}
          />,
          document.body,
        )}
    </>
  );
}

async function readState(collectionId: number) {
  const state = await call<SyncState>('sync.list');
  if (state.collectionId !== collectionId) throw new Error('Collection changed');
  return state;
}

function SyncDialog({ collectionId, onRefresh, close }: PhoneActionProps & { close: () => void }) {
  const [data, setData] = useState<SyncState>();
  const [folder, setFolder] = useState<Folder>();
  const [removal, setRemoval] = useState<Removal>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus();
    let active = true;
    readState(collectionId)
      .then((state) => {
        if (active) setData(state);
      })
      .catch(() => {
        if (active) setError('Не вдалося отримати список папок.');
      });
    return () => {
      active = false;
    };
  }, [collectionId]);

  async function run(operation: string, input?: unknown) {
    setBusy(true);
    setError('');
    try {
      if (operation === 'sync.pick') {
        const picked = await call<Folder | null>(operation);
        setFolder(picked ?? undefined);
      } else if (operation === 'sync.cancel') {
        await call(operation);
        setFolder(undefined);
      } else {
        if (operation !== 'sync.list') {
          await call(operation, input);
          setRemoval(undefined);
          setFolder(undefined);
          onRefresh();
        }
        setData(await readState(collectionId));
      }
    } catch {
      setError(
        operation === 'sync.pick'
          ? 'Виберіть доступну папку, яка не перетинається з іншими.'
          : 'Не вдалося оновити синхронізацію. Перевірте з’єднання й повторіть спробу.',
      );
    } finally {
      setBusy(false);
    }
  }
  function dismiss() {
    if (folder) void call('sync.cancel').catch(() => {});
    close();
  }
  const local = data?.installations.find((device) => device.id === data.localId);
  return (
    <Dialog title="Синхронізація" className="phone-sync" onClose={busy ? undefined : dismiss}>
      <div tabIndex={-1} ref={panel} className="dialog-form form-stack" aria-busy={busy}>
        <p className="muted">З телефона · Лише для вас</p>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        {!data && !error && <p role="status">Завантажуємо папки…</p>}
        {removal ? (
          <>
            <p>Від’єднати «{removal.label}»? Усі додані спогади залишаться в Gugum.</p>
            {removal.operation === 'sync.removeDevice' && (
              <p>Щоб заборонити доступ до облікового запису, відкличте дозвіл в Authentik.</p>
            )}
            <div className="dialog-actions">
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => setRemoval(undefined)}
              >
                Скасувати
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(removal.operation, removal.data)}
              >
                Від’єднати
              </button>
            </div>
          </>
        ) : folder && data ? (
          <AssignmentForm {...{ folder, data, busy, run }} label={local?.label} />
        ) : (
          <>
            {data && (
              <>
                <button type="button" disabled={busy} onClick={() => void run('sync.pick')}>
                  Додати папку
                </button>
                <SyncDevices {...{ data, busy, run, setRemoval }} />
              </>
            )}
            {(data || error) && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void run('sync.list')}
              >
                Оновити
              </button>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
