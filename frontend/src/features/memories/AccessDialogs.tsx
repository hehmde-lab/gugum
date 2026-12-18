import { FormEvent, useState } from 'react';
import { api, Collection, User } from '../../api';
import { DialogProps } from './dialogs';
import { Dialog } from '../../shared/Dialog';
import { useEligibleUsers } from './useEligibleUsers';
import { accessRules } from './accessRules';
function permissionLabel(permission: 'VIEW' | 'CONTRIBUTE') {
  return permission === 'CONTRIBUTE' ? 'перегляд і додавання' : 'лише перегляд';
}

export function AccessDialogs({
  activeDialog,
  setActiveDialog,
  closeDialog,
  saving,
  setSaving,
  error,
  setError,
  handleRequestError,
  selected,
  session,
  users,
  platform,
  loadCollections,
  clearCaches,
}: DialogProps & {
  users: User[];
  platform: boolean;
  loadCollections: () => Promise<void>;
  clearCaches: () => void;
}) {
  const [accessGrantToDelete, setAccessGrantToDelete] =
    useState<Collection['accessList'][number]>();
  const [accessEmail, setAccessEmail] = useState('');
  const [accessPermission, setAccessPermission] = useState<'VIEW' | 'CONTRIBUTE'>('VIEW');
  const { accessSubject, setAccessSubject, eligibleUsers, directoryError } = useEligibleUsers(
    platform,
    { session, activeDialog, selected },
  );
  const [role, setRole] = useState<'OWNER' | 'MEMBER'>('MEMBER');
  const [rolePermission, setRolePermission] = useState<'VIEW' | 'CONTRIBUTE'>('VIEW');
  const { userAccessBlockReason, roleAccessBlockReason } = accessRules({
    selected,
    users,
    platform,
    accessEmail,
    accessSubject,
    accessPermission,
    role,
  });
  async function grantUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setSaving(true);
    setError(undefined);
    try {
      await api.grantUserAccess(
        session.accessToken,
        selected.id,
        platform ? accessSubject : accessEmail,
        accessPermission,
      );
      clearCaches();
      setAccessEmail('');
      setAccessSubject('');
      await loadCollections();
      setActiveDialog(undefined);
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося надати доступ.');
    } finally {
      setSaving(false);
    }
  }
  async function grantRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setSaving(true);
    setError(undefined);
    try {
      await api.grantRoleAccess(session.accessToken, selected.id, role, rolePermission);
      clearCaches();
      await loadCollections();
      setActiveDialog(undefined);
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося надати доступ.');
    } finally {
      setSaving(false);
    }
  }
  function requestAccessRevocation(grant: Collection['accessList'][number]) {
    setAccessGrantToDelete(grant);
    setActiveDialog('DELETE_ACCESS');
  }
  async function revokeAccess() {
    if (!selected || !accessGrantToDelete) return;
    setSaving(true);
    setError(undefined);
    try {
      await api.revokeAccess(session.accessToken, selected.id, accessGrantToDelete.id);
      clearCaches();
      await loadCollections();
      setAccessGrantToDelete(undefined);
      setActiveDialog(undefined);
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося прибрати доступ.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {activeDialog === 'ACCESS' && selected && (
        <Dialog title="Доступ до колекції" onClose={closeDialog}>
          <div className="dialog-form">
            <p className="muted">
              Надайте перегляд або можливість додавати спогади. Зміни застосовуються одразу.
              {!selected.global &&
                ' Усі, хто має доступ, бачитимуть автоматичні категорії та підтверджені імена на фото.'}
            </p>
            <section className="current-access">
              <h3>Поточний доступ</h3>
              <ul>
                <li>
                  <strong>{selected.global ? 'Уся сім’я' : selected.createdByEmail}</strong> —{' '}
                  {selected.global ? 'перегляд і додавання за замовчуванням' : 'власник колекції'}
                </li>
                {selected.accessList.map((grant) => (
                  <li className="current-access-grant" key={grant.id}>
                    <span>
                      <strong>
                        {grant.userEmail ??
                          (grant.role === 'MEMBER' ? 'Усі учасники' : 'Усі власники')}
                      </strong>{' '}
                      — {permissionLabel(grant.permission)}
                    </span>
                    <button
                      type="button"
                      className="danger-link"
                      onClick={() => requestAccessRevocation(grant)}
                    >
                      Видалити
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            <section className="dialog-access-section">
              <h3>Користувач</h3>
              <form onSubmit={grantUser} className="form-stack">
                {platform ? (
                  <>
                    <p className="muted">
                      {directoryError
                        ? 'Не вдалося завантажити користувачів платформи.'
                        : 'Оберіть користувача, який уже увійшов до Gugum.'}
                    </p>
                    <label>
                      Користувач
                      <select
                        value={accessSubject}
                        onChange={(event) => setAccessSubject(event.target.value)}
                        required
                      >
                        <option value="">Оберіть користувача</option>
                        {eligibleUsers.map((user) => (
                          <option key={user.subject} value={user.subject}>
                            {user.name ? `${user.name} · ${user.email}` : user.email}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                ) : (
                  <>
                    <label>
                      Електронна пошта
                      <input
                        list="family-users"
                        type="email"
                        placeholder="user@example.com"
                        value={accessEmail}
                        onChange={(event) => setAccessEmail(event.target.value)}
                        required
                        autoFocus
                      />
                    </label>
                    <datalist id="family-users">
                      {users.map((user) => (
                        <option key={user.id} value={user.email}>
                          {user.role === 'OWNER' ? 'Власник' : 'Учасник'}
                        </option>
                      ))}
                    </datalist>
                  </>
                )}
                <label>
                  Рівень доступу
                  <select
                    value={accessPermission}
                    onChange={(event) =>
                      setAccessPermission(event.target.value as 'VIEW' | 'CONTRIBUTE')
                    }
                  >
                    <option value="VIEW">Лише перегляд</option>
                    <option value="CONTRIBUTE">Перегляд і додавання</option>
                  </select>
                </label>
                {userAccessBlockReason && (
                  <p className="access-notice" role="status">
                    {userAccessBlockReason}
                  </p>
                )}
                <button disabled={saving || Boolean(userAccessBlockReason)}>
                  Додати користувача
                </button>
              </form>
            </section>
            <section className="dialog-access-section">
              <h3>Роль</h3>
              <form onSubmit={grantRole} className="form-stack">
                <label>
                  Кому
                  <select
                    value={role}
                    onChange={(event) => setRole(event.target.value as 'OWNER' | 'MEMBER')}
                  >
                    <option value="MEMBER">Усі учасники</option>
                    <option value="OWNER">Усі власники</option>
                  </select>
                </label>
                <label>
                  Рівень доступу
                  <select
                    value={rolePermission}
                    onChange={(event) =>
                      setRolePermission(event.target.value as 'VIEW' | 'CONTRIBUTE')
                    }
                  >
                    <option value="VIEW">Лише перегляд</option>
                    <option value="CONTRIBUTE">Перегляд і додавання</option>
                  </select>
                </label>
                {roleAccessBlockReason && (
                  <p className="access-notice" role="status">
                    {roleAccessBlockReason}
                  </p>
                )}
                <button className="secondary" disabled={saving || Boolean(roleAccessBlockReason)}>
                  Додати роль
                </button>
              </form>
            </section>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <button type="button" className="secondary" onClick={closeDialog}>
                Готово
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {activeDialog === 'DELETE_ACCESS' && accessGrantToDelete && (
        <Dialog title="Прибрати доступ" onClose={closeDialog}>
          <div className="dialog-form">
            <p>
              Прибрати право <strong>{permissionLabel(accessGrantToDelete.permission)}</strong> для{' '}
              <strong>
                {accessGrantToDelete.userEmail ??
                  (accessGrantToDelete.role === 'MEMBER' ? 'усіх учасників' : 'усіх власників')}
              </strong>
              ?
            </p>
            <p className="muted">Користувачі, які мають доступ через інші права, збережуть його.</p>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <button type="button" className="secondary" onClick={closeDialog}>
                Скасувати
              </button>
              <button
                type="button"
                className="danger-button"
                onClick={() => void revokeAccess()}
                disabled={saving}
              >
                {saving ? 'Видаляємо…' : 'Так, прибрати'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
