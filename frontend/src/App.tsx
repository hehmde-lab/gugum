import { FormEvent, useCallback, useEffect, useState } from 'react';
import { api, Memory, Session } from './api';

const sessionStorageKey = 'gugum-session';

const formatDate = (value: string) => new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
}).format(new Date(value));

const formatSize = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;

function Login({ onLogin }: { onLogin: (session: Session) => void }) {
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
      setError(reason instanceof Error ? reason.message : 'Не вдалося увійти до облікового запису.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-layout">
      <section className="login-card">
        <p className="eyebrow">Сімейні спогади Gugum</p>
        <h1>З поверненням</h1>
        <p className="muted">Увійдіть, щоб переглядати та зберігати важливі сімейні моменти.</p>
        <form onSubmit={submit} className="form-stack">
          <label>Електронна пошта<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" /></label>
          <label>Пароль<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="current-password" /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="submit" disabled={submitting}>{submitting ? 'Входимо…' : 'Увійти'}</button>
        </form>
      </section>
    </main>
  );
}

function MemoryCard({ memory }: { memory: Memory }) {
  return (
    <article className="memory-card">
      <div className="memory-heading">
        <div><h3>{memory.title}</h3><p>{formatDate(memory.createdAt)} · {memory.createdByEmail}</p></div>
        <span>{memory.assets.length} {memory.assets.length === 1 ? 'медіафайл' : 'медіафайлів'}</span>
      </div>
      <p className="memory-description">{memory.description}</p>
      {memory.assets.length > 0 && <div className="asset-grid">
        {memory.assets.map((asset) => (
          <div className="asset" key={asset.id}>
            {asset.status === 'READY' && asset.downloadUrl && asset.contentType.startsWith('image/')
              ? <img src={asset.downloadUrl} alt={asset.filename} />
              : asset.status === 'READY' && asset.downloadUrl && asset.contentType.startsWith('video/')
                ? <video controls preload="metadata" src={asset.downloadUrl} />
                : <div className="asset-pending">Очікує на завантаження</div>}
            <p title={asset.filename}>{asset.filename}</p>
            <small>{formatSize(asset.sizeBytes)}</small>
          </div>
        ))}
      </div>}
    </article>
  );
}

function Workspace({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const [memories, setMemories] = useState<Memory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);

  const loadMemories = useCallback(async () => {
    setLoading(true);
    try {
      setMemories(await api.listMemories(session.accessToken));
      setError(undefined);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не вдалося завантажити спогади.');
    } finally {
      setLoading(false);
    }
  }, [session.accessToken]);

  useEffect(() => { void loadMemories(); }, [loadMemories]);

  async function createMemory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (files.some((file) => !file.type.startsWith('image/') && !file.type.startsWith('video/'))) {
      setError('До спогаду можна додавати лише зображення та відео.');
      return;
    }
    setSaving(true);
    setError(undefined);
    try {
      const memory = await api.createMemory(session.accessToken, title, description);
      for (const file of files) {
        const upload = await api.createUpload(session.accessToken, memory.id, file);
        await api.uploadFile(upload.uploadUrl, file);
        await api.completeUpload(session.accessToken, memory.id, upload.assetId);
      }
      setTitle('');
      setDescription('');
      setFiles([]);
      await loadMemories();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не вдалося зберегти спогад.');
      await loadMemories();
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="workspace">
      <header className="app-header">
        <div><p className="eyebrow">Gugum</p><h1>Сімейні спогади</h1></div>
        <div className="account"><span>{session.email} · {session.role === 'OWNER' ? 'власник' : 'учасник'}</span><button className="secondary" onClick={onLogout}>Вийти</button></div>
      </header>
      {session.role === 'OWNER' && <section className="composer">
        <div><p className="eyebrow">Новий спогад</p><h2>Збережіть момент</h2></div>
        <form onSubmit={createMemory} className="composer-form">
          <label>Назва<input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={255} /></label>
          <label>Опис<textarea value={description} onChange={(event) => setDescription(event.target.value)} required maxLength={4000} rows={3} /></label>
          <label className="file-input">Зображення або відео<input type="file" accept="image/*,video/*" multiple onChange={(event) => setFiles(Array.from(event.target.files ?? []))} /></label>
          {files.length > 0 && <p className="selected-files">Вибрано файлів: {files.length}</p>}
          <button type="submit" disabled={saving}>{saving ? 'Завантажуємо медіа…' : 'Зберегти спогад'}</button>
        </form>
      </section>}
      <section className="memory-feed">
        <div className="section-heading"><div><p className="eyebrow">Спільна колекція</p><h2>Останні спогади</h2></div><button className="secondary" onClick={() => void loadMemories()} disabled={loading}>Оновити</button></div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {loading ? <p className="muted">Завантажуємо спогади…</p> : memories.length === 0 ? <p className="empty-state">Спогадів ще немає. Додайте перший сімейний момент вище.</p> : <div className="memory-list">{memories.map((memory) => <MemoryCard key={memory.id} memory={memory} />)}</div>}
      </section>
    </main>
  );
}

const App = () => {
  const [session, setSession] = useState<Session | null>(() => {
    const stored = localStorage.getItem(sessionStorageKey);
    return stored ? JSON.parse(stored) as Session : null;
  });

  function login(nextSession: Session) {
    localStorage.setItem(sessionStorageKey, JSON.stringify(nextSession));
    setSession(nextSession);
  }

  function logout() {
    localStorage.removeItem(sessionStorageKey);
    setSession(null);
  }

  return session ? <Workspace session={session} onLogout={logout} /> : <Login onLogin={login} />;
};

export default App;
