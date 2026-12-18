import { FormEvent, useCallback, useEffect, useState } from 'react';
import { api, ApiError, Session, User } from '../../api';
import { useAccountNames } from '../../shared/accountNames';

export function Admin({
  session,
  platform,
  onBackToMemories,
  onLogout,
  onUnauthorized,
}: {
  session: Session;
  platform: boolean;
  onBackToMemories: () => void;
  onLogout: () => void;
  onUnauthorized: () => void;
}) {
  const [users, setUsers] = useState<User[]>([]);
  const accountName = useAccountNames(users, session);
  const [email, setEmail] = useState('');
  const [temporaryPassword, setTemporaryPassword] = useState<{ email: string; value: string }>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleError = useCallback(
    (reason: unknown, fallback: string) => {
      if (reason instanceof ApiError && reason.sessionInvalid) {
        onUnauthorized();
        return;
      }
      setError(reason instanceof Error ? reason.message : fallback);
    },
    [onUnauthorized],
  );

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      setUsers(await api.listUsers(session.accessToken));
    } catch (reason) {
      handleError(reason, 'Не вдалося завантажити користувачів.');
    } finally {
      setLoading(false);
    }
  }, [handleError, session.accessToken]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  async function createMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(undefined);
    setCopied(false);
    setTemporaryPassword(undefined);
    try {
      const created = await api.createMember(session.accessToken, email);
      setEmail('');
      if (created.temporaryPassword)
        setTemporaryPassword({ email: created.email, value: created.temporaryPassword });
      setUsers((current) =>
        [
          ...current,
          {
            id: created.id,
            email: created.email,
            role: created.role,
            displayName: created.displayName,
          },
        ].sort((left, right) => left.email.localeCompare(right.email)),
      );
    } catch (reason) {
      handleError(reason, 'Не вдалося створити обліковий запис.');
    } finally {
      setSaving(false);
    }
  }

  async function copyTemporaryPassword() {
    if (!temporaryPassword) return;
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(temporaryPassword.value);
      } else {
        const field = document.createElement('textarea');
        field.value = temporaryPassword.value;
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.appendChild(field);
        field.select();
        const copiedValue = document.execCommand('copy');
        field.remove();
        if (!copiedValue) throw new Error('Copy failed');
      }
      setCopied(true);
    } catch {
      setError('Не вдалося скопіювати пароль. Скопіюйте його вручну.');
    }
  }

  return (
    <main className="admin-space">
      <header className="admin-header">
        <div>
          <p className="eyebrow">Лише для власника</p>
          <h1>Адміністрування</h1>
        </div>
        <div className="admin-header-actions">
          <button type="button" className="secondary" onClick={onBackToMemories}>
            До спогадів
          </button>
          <button type="button" className="admin-logout" onClick={onLogout}>
            Вийти
          </button>
        </div>
      </header>
      <section className="admin-grid">
        <section className="admin-card" aria-labelledby="new-member-title">
          <p className="eyebrow">Новий обліковий запис</p>
          <h2 id="new-member-title">Додати користувача</h2>
          {platform ? (
            <p className="muted">
              Облікові записи та доступ до Gugum налаштовує адміністратор платформи.
            </p>
          ) : (
            <>
              <p className="muted">
                Gugum створить надійний тимчасовий пароль. Покажемо його лише один раз.
              </p>
              <form onSubmit={createMember} className="form-stack">
                <label>
                  Електронна пошта
                  <input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="user@example.com"
                    required
                    maxLength={320}
                    autoFocus
                  />
                </label>
                <button type="submit" disabled={saving}>
                  {saving ? 'Створюємо…' : 'Створити користувача'}
                </button>
              </form>
            </>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {temporaryPassword && (
            <div className="temporary-password" role="status">
              <p className="eyebrow">Передайте користувачу</p>
              <strong>{accountName(temporaryPassword.email)}</strong>
              <code>{temporaryPassword.value}</code>
              <p>Збережіть цей пароль зараз — повторно його не буде показано.</p>
              <button
                type="button"
                className="secondary"
                onClick={() => void copyTemporaryPassword()}
              >
                {copied ? 'Скопійовано' : 'Скопіювати пароль'}
              </button>
            </div>
          )}
        </section>
        <section className="admin-card" aria-labelledby="users-title">
          <div className="admin-users-heading">
            <div>
              <p className="eyebrow">
                {platform ? 'Користувачі, які вже входили' : 'Поточні облікові записи'}
              </p>
              <h2 id="users-title">Користувачі</h2>
            </div>
            <button
              type="button"
              className="secondary"
              onClick={() => void loadUsers()}
              disabled={loading}
            >
              Оновити
            </button>
          </div>
          {loading ? (
            <p className="muted">Завантажуємо…</p>
          ) : (
            <ul className="admin-user-list">
              {users.map((user) => (
                <li key={user.id}>
                  <span>{accountName(user.email, user.subject)}</span>
                  {!platform && <small>{user.role === 'OWNER' ? 'Власник' : 'Учасник'}</small>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </section>
    </main>
  );
}
