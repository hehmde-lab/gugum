import { useState } from 'react';
import type { SyncState, Folder, Removal } from './SyncAction';
export function SyncDevices({
  data,
  busy,
  run,
  setRemoval,
}: {
  data: SyncState;
  busy: boolean;
  run: (operation: string, input?: unknown) => Promise<void>;
  setRemoval: (m: Removal) => void;
}) {
  return (
    <>
      {data.installations.map((device) => (
        <section key={device.id}>
          <h3>
            {device.label}
            {device.id === data.localId ? ' · Цей пристрій' : ''}
          </h3>
          {data.assignments
            .filter((a) => a.installationId === device.id)
            .map((item) => (
              <div key={item.id} className="sync-folder">
                <p>
                  <strong>{item.label}</strong> →{' '}
                  {data.albums.find((a) => a.id === item.albumId)?.name}
                </p>
                <p role="status">
                  {!item.enabled
                    ? 'Призупинено'
                    : item.status || (!item.lastImport && 'Очікуємо на перше фото')}
                </p>
                {typeof item.pending === 'number' && <p>У черзі: {item.pending}</p>}
                {item.lastImport && (
                  <p>Останнє отримане фото: {new Date(item.lastImport).toLocaleString('uk-UA')}</p>
                )}
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run('sync.toggle', {
                      id: item.id,
                      revision: item.revision,
                      enabled: !item.enabled,
                    })
                  }
                >
                  {item.enabled ? 'Призупинити' : 'Відновити'}
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    setRemoval({
                      label: item.label,
                      operation: 'sync.disconnect',
                      data: { id: item.id, revision: item.revision },
                    })
                  }
                >
                  Від’єднати папку
                </button>
              </div>
            ))}
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() =>
              setRemoval({
                label: device.label,
                operation: 'sync.removeDevice',
                data: { id: device.id },
              })
            }
          >
            Від’єднати пристрій
          </button>
        </section>
      ))}
    </>
  );
}
export function AssignmentForm({
  folder,
  data,
  label,
  busy,
  run,
}: {
  folder: Folder;
  data: SyncState;
  label?: string;
  busy: boolean;
  run: (operation: string, input?: unknown) => Promise<void>;
}) {
  const [album, setAlbum] = useState('');
  const [name, setName] = useState('');
  const [wifi, setWifi] = useState(true);
  const [existing, setExisting] = useState(false);
  return (
    <form
      className="form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && (album || name.trim()))
          void run('sync.confirm', {
            sourceId: folder.sourceId,
            wifi,
            existing,
            ...(album ? { albumId: Number(album) } : { newAlbumName: name.trim() }),
          });
      }}
    >
      <h3>{label && label + ' · '}Цей пристрій</h3>
      <p>
        Папка на телефоні · <strong>{folder.label}</strong>
      </p>
      <button
        type="button"
        className="secondary"
        disabled={busy}
        onClick={() => void run('sync.pick')}
      >
        Змінити папку
      </button>
      <label>
        Альбом
        <select value={album} disabled={busy} onChange={(event) => setAlbum(event.target.value)}>
          <option value="">Створити альбом</option>
          {data.albums
            .filter((a) => a.id > 0)
            .map((a) => (
              <option value={a.id} key={a.id}>
                {a.name}
              </option>
            ))}
        </select>
      </label>
      {!album && (
        <label>
          Назва альбому
          <input
            required
            maxLength={255}
            autoFocus
            value={name}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      )}
      <label className="sync-choice">
        <input
          type="checkbox"
          checked={wifi}
          disabled={busy}
          onChange={(event) => setWifi(event.target.checked)}
        />
        Лише через Wi-Fi
      </label>
      <label className="sync-choice">
        <input
          type="checkbox"
          checked={existing}
          disabled={busy}
          onChange={(event) => setExisting(event.target.checked)}
        />
        Додати також наявні фото
      </label>
      <p className="muted">Якщо видалити фото з телефона, воно залишиться в Gugum.</p>
      <div className="dialog-actions">
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => void run('sync.cancel')}
        >
          Скасувати
        </button>
        <button type="submit" disabled={busy || (!album && !name.trim())}>
          Увімкнути синхронізацію
        </button>
      </div>
    </form>
  );
}
