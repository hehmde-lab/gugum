import { FormEvent, useState } from 'react';
import { api, Session } from '../../api';

export function Login({
  onLogin,
  notice,
}: {
  onLogin: (session: Session) => void;
  notice?: string;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(undefined);
    try {
      onLogin(await api.login(email, password));
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Не вдалося увійти до облікового запису.',
      );
    } finally {
      setSubmitting(false);
    }
  }
  return (
    <main className="login-layout">
      <section className="login-card">
        <p className="eyebrow">Сімейні спогади</p>
        <h1>З поверненням</h1>
        <p className="muted">Увійдіть, щоб переглядати та зберігати важливі сімейні моменти.</p>
        <form onSubmit={submit} className="form-stack">
          <label>
            Електронна пошта
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              autoComplete="email"
            />
          </label>
          <label>
            Пароль
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              autoComplete="current-password"
            />
          </label>
          {notice && (
            <p className="form-error" role="alert">
              {notice}
            </p>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" disabled={submitting}>
            {submitting ? 'Входимо…' : 'Увійти'}
          </button>
        </form>
      </section>
    </main>
  );
}
