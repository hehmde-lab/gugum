import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { api, Collection, Memory, Session, User } from './api';

const sessionStorageKey = 'gugum-session';
const formatDate = (value: string) => new Intl.DateTimeFormat('uk-UA', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const formatSize = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} МБ`;

function Login({ onLogin }: { onLogin: (session: Session) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSubmitting(true); setError(undefined);
    try { onLogin(await api.login(email, password)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Не вдалося увійти до облікового запису.'); }
    finally { setSubmitting(false); }
  }
  return <main className="login-layout"><section className="login-card">
    <p className="eyebrow">Сімейні спогади Gugum</p><h1>З поверненням</h1>
    <p className="muted">Увійдіть, щоб переглядати та зберігати важливі сімейні моменти.</p>
    <form onSubmit={submit} className="form-stack">
      <label>Електронна пошта<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" /></label>
      <label>Пароль<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="current-password" /></label>
      {error && <p className="form-error" role="alert">{error}</p>}<button type="submit" disabled={submitting}>{submitting ? 'Входимо…' : 'Увійти'}</button>
    </form>
  </section></main>;
}

function MemoryCard({ memory }: { memory: Memory }) {
  return <article className="memory-card">
    <div className="memory-heading"><div><h3>{memory.title}</h3><p>{formatDate(memory.createdAt)} · {memory.createdByEmail}</p></div><span>{memory.assets.length} медіафайлів</span></div>
    <p className="memory-description">{memory.description}</p>
    {memory.assets.length > 0 && <div className="asset-grid">{memory.assets.map((asset) => <div className="asset" key={asset.id}>
      {asset.status === 'READY' && asset.viewUrl && asset.contentType.startsWith('image/') ? <img src={asset.viewUrl} alt={asset.filename} />
        : asset.status === 'READY' && asset.viewUrl && asset.contentType.startsWith('video/') ? <video controls preload="metadata" src={asset.viewUrl} />
          : <div className="asset-pending">Очікує на завантаження</div>}
      <p title={asset.filename}>{asset.filename}</p><small>{formatSize(asset.sizeBytes)}</small>
      {asset.status === 'READY' && asset.downloadUrl && <a className="download-link" href={asset.downloadUrl} download={asset.filename}>Завантажити</a>}
    </div>)}</div>}
  </article>;
}

function Workspace({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [selectedCollectionId, setSelectedCollectionId] = useState<number>();
  const [memories, setMemories] = useState<Memory[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [title, setTitle] = useState(''); const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]); const fileInput = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState(''); const [newCollectionDescription, setNewCollectionDescription] = useState('');
  const [accessEmail, setAccessEmail] = useState(''); const [accessPermission, setAccessPermission] = useState<'VIEW' | 'CONTRIBUTE'>('VIEW');
  const [role, setRole] = useState<'OWNER' | 'MEMBER'>('MEMBER');

  const selected = collections.find((collection) => collection.id === selectedCollectionId);
  const loadCollections = useCallback(async () => {
    const next = await api.listCollections(session.accessToken);
    setCollections(next);
    setSelectedCollectionId((current) => next.some((collection) => collection.id === current) ? current : next[0]?.id);
  }, [session.accessToken]);
  const loadMemories = useCallback(async (collectionId: number) => {
    setLoading(true);
    try { setMemories(await api.listMemories(session.accessToken, collectionId)); setError(undefined); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Не вдалося завантажити спогади.'); }
    finally { setLoading(false); }
  }, [session.accessToken]);

  useEffect(() => { void (async () => { try { await Promise.all([loadCollections(), api.listUsers(session.accessToken).then(setUsers)]); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Не вдалося завантажити колекції.'); setLoading(false); } })(); }, [loadCollections, session.accessToken]);
  useEffect(() => { if (selectedCollectionId) void loadMemories(selectedCollectionId); }, [loadMemories, selectedCollectionId]);

  async function createCollection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(undefined);
    try { const created = await api.createCollection(session.accessToken, newCollectionName, newCollectionDescription); await loadCollections(); setSelectedCollectionId(created.id); setNewCollectionName(''); setNewCollectionDescription(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Не вдалося створити колекцію.'); }
    finally { setSaving(false); }
  }
  async function createMemory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return;
    if (files.some((file) => !file.type.startsWith('image/') && !file.type.startsWith('video/'))) { setError('До спогаду можна додавати лише зображення та відео.'); return; }
    setSaving(true); setError(undefined);
    try {
      const memory = await api.createMemory(session.accessToken, selected.id, title, description);
      for (const file of files) { const upload = await api.createUpload(session.accessToken, selected.id, memory.id, file); await api.uploadFile(upload.uploadUrl, file); await api.completeUpload(session.accessToken, selected.id, memory.id, upload.assetId); }
      setTitle(''); setDescription(''); setFiles([]); if (fileInput.current) fileInput.current.value = ''; await loadMemories(selected.id);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Не вдалося зберегти спогад.'); await loadMemories(selected.id); }
    finally { setSaving(false); }
  }
  async function grantUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return; setSaving(true); setError(undefined);
    try { await api.grantUserAccess(session.accessToken, selected.id, accessEmail, accessPermission); setAccessEmail(''); await loadCollections(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Не вдалося надати доступ.'); }
    finally { setSaving(false); }
  }
  async function grantRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return; setSaving(true); setError(undefined);
    try { await api.grantRoleAccess(session.accessToken, selected.id, role, accessPermission); await loadCollections(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Не вдалося надати доступ.'); }
    finally { setSaving(false); }
  }

  return <main className="workspace">
    <header className="app-header"><div><p className="eyebrow">Gugum</p><h1>Сімейні спогади</h1></div><div className="account"><span>{session.email} · {session.role === 'OWNER' ? 'власник' : 'учасник'}</span><button className="secondary" onClick={onLogout}>Вийти</button></div></header>
    <section className="collection-layout">
      <aside className="collection-sidebar"><div className="section-heading"><h2>Колекції</h2></div>
        <nav>{collections.map((collection) => <button key={collection.id} className={collection.id === selectedCollectionId ? 'collection-item selected' : 'collection-item'} onClick={() => setSelectedCollectionId(collection.id)}><strong>{collection.name}</strong><small>{collection.global ? 'Сімейна' : collection.canManage ? 'Ваша' : 'Надано доступ'}</small></button>)}</nav>
        <form onSubmit={createCollection} className="form-stack compact-form"><h3>Нова колекція</h3><label>Назва<input value={newCollectionName} onChange={(event) => setNewCollectionName(event.target.value)} required maxLength={255} /></label><label>Опис<textarea value={newCollectionDescription} onChange={(event) => setNewCollectionDescription(event.target.value)} maxLength={1000} rows={2} /></label><button disabled={saving}>Створити</button></form>
      </aside>
      <div className="collection-content">
        {selected && <><section className="section-heading collection-title"><div><p className="eyebrow">{selected.global ? 'Спільна колекція' : 'Колекція'}</p><h2>{selected.name}</h2>{selected.description && <p className="muted">{selected.description}</p>}</div><button className="secondary" onClick={() => void loadMemories(selected.id)} disabled={loading}>Оновити</button></section>
          {selected.canContribute && <section className="composer"><div><p className="eyebrow">Новий спогад</p><h2>Збережіть момент</h2></div><form onSubmit={createMemory} className="composer-form"><label>Назва<input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={255} /></label><label>Опис<textarea value={description} onChange={(event) => setDescription(event.target.value)} required maxLength={4000} rows={3} /></label><label className="file-input">Зображення або відео<input ref={fileInput} type="file" accept="image/*,video/*" multiple onChange={(event) => setFiles(Array.from(event.target.files ?? []))} /></label>{files.length > 0 && <p className="selected-files">Вибрано файлів: {files.length}</p>}<button type="submit" disabled={saving}>{saving ? 'Завантажуємо медіа…' : 'Зберегти спогад'}</button></form></section>}
          {selected.canManage && <section className="access-panel"><h3>Доступ до колекції</h3><p className="muted">Додайте користувача за електронною поштою або надайте доступ ролі.</p><div className="access-forms"><form onSubmit={grantUser} className="inline-form"><input list="family-users" type="email" placeholder="user@example.com" value={accessEmail} onChange={(event) => setAccessEmail(event.target.value)} required /><datalist id="family-users">{users.map((user) => <option key={user.id} value={user.email}>{user.role === 'OWNER' ? 'Власник' : 'Учасник'}</option>)}</datalist><select value={accessPermission} onChange={(event) => setAccessPermission(event.target.value as 'VIEW' | 'CONTRIBUTE')}><option value="VIEW">Перегляд</option><option value="CONTRIBUTE">Перегляд і додавання</option></select><button disabled={saving}>Додати користувача</button></form><form onSubmit={grantRole} className="inline-form"><select value={role} onChange={(event) => setRole(event.target.value as 'OWNER' | 'MEMBER')}><option value="MEMBER">Усі учасники</option><option value="OWNER">Усі власники</option></select><button disabled={saving}>Додати роль</button></form></div>{selected.accessList.length > 0 && <ul className="access-list">{selected.accessList.map((grant) => <li key={grant.id}>{grant.userEmail ?? (grant.role === 'MEMBER' ? 'Усі учасники' : 'Усі власники')} — {grant.permission === 'CONTRIBUTE' ? 'перегляд і додавання' : 'перегляд'}</li>)}</ul>}</section>}
          <section className="memory-feed">{error && <p className="form-error" role="alert">{error}</p>}{loading ? <p className="muted">Завантажуємо спогади…</p> : memories.length === 0 ? <p className="empty-state">У цій колекції ще немає спогадів.</p> : <div className="memory-list">{memories.map((memory) => <MemoryCard key={memory.id} memory={memory} />)}</div>}</section>
        </>}
      </div>
    </section>
  </main>;
}

const App = () => {
  const [session, setSession] = useState<Session | null>(() => { const stored = localStorage.getItem(sessionStorageKey); return stored ? JSON.parse(stored) as Session : null; });
  function login(nextSession: Session) { localStorage.setItem(sessionStorageKey, JSON.stringify(nextSession)); setSession(nextSession); }
  function logout() { localStorage.removeItem(sessionStorageKey); setSession(null); }
  return session ? <Workspace session={session} onLogout={logout} /> : <Login onLogin={login} />;
};
export default App;
