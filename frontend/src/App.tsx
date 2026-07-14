import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { api, Album, ApiError, Asset, Collection, Memory, Session, User } from './api';

const sessionStorageKey = 'gugum-session';
const formatDate = (value: string) => new Intl.DateTimeFormat('uk-UA', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const formatSize = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} МБ`;
type MemoryView = 'LATEST' | 'ALL';
type MediaTypeFilter = 'ALL' | 'IMAGE' | 'VIDEO';
type ActiveDialog = 'MEMORY' | 'COLLECTION' | 'ACCESS' | 'DELETE_MEMORY' | 'DELETE_ACCESS' | undefined;

function Login({ onLogin, notice }: { onLogin: (session: Session) => void; notice?: string }) {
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
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}<button type="submit" disabled={submitting}>{submitting ? 'Входимо…' : 'Увійти'}</button>
    </form>
  </section></main>;
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  return <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="dialog" role="dialog" aria-modal="true" aria-label={title}>
      <header className="dialog-header"><h2>{title}</h2><button type="button" className="dialog-close" onClick={onClose} aria-label="Закрити вікно">×</button></header>
      {children}
    </section>
  </div>;
}

function MemoryCard({ memory, onDelete }: { memory: Memory; onDelete?: (memory: Memory) => void }) {
  return <article className="memory-card">
    <div className="memory-heading"><div><h3>{memory.title}</h3><p>{formatDate(memory.createdAt)} · {memory.createdByEmail}</p></div><div className="memory-card-actions"><span>{memory.assets.length} медіафайлів</span>{onDelete && <button type="button" className="danger-link" onClick={() => onDelete(memory)}>Видалити</button>}</div></div>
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

function hasMediaType(memory: Memory, mediaType: Exclude<MediaTypeFilter, 'ALL'>) {
  return memory.assets.some((asset) => asset.contentType.startsWith(mediaType === 'IMAGE' ? 'image/' : 'video/'));
}

function permissionCovers(existing: 'VIEW' | 'CONTRIBUTE', requested: 'VIEW' | 'CONTRIBUTE') {
  return existing === 'CONTRIBUTE' || existing === requested;
}

function permissionLabel(permission: 'VIEW' | 'CONTRIBUTE') {
  return permission === 'CONTRIBUTE' ? 'перегляд і додавання' : 'лише перегляд';
}

function AllMemoriesGrid({ memories, mediaTypeFilter, onDelete }: { memories: Memory[]; mediaTypeFilter: MediaTypeFilter; onDelete?: (memory: Memory) => void }) {
  const items = memories.flatMap<{ memory: Memory; asset?: Asset }>((memory) => {
    const assets = memory.assets.filter((asset) => mediaTypeFilter === 'ALL' || asset.contentType.startsWith(mediaTypeFilter === 'IMAGE' ? 'image/' : 'video/'));
    return assets.length > 0 ? assets.map((asset) => ({ memory, asset })) : memory.assets.length === 0 && mediaTypeFilter === 'ALL' ? [{ memory, asset: undefined }] : [];
  });

  return <div className="all-memories-grid">{items.map(({ memory, asset }) => {
    const readyForPreview = asset?.status === 'READY' && asset.viewUrl;
    const mediaKind = !asset ? 'Без медіа' : asset.contentType.startsWith('image/') ? 'Зображення' : 'Відео';
    return <article className="memory-grid-card" key={asset?.id ?? `memory-${memory.id}`}>
      <div className="memory-grid-preview">
        {readyForPreview && asset.contentType.startsWith('image/') ? <img src={asset.viewUrl!} alt={asset.filename} />
          : readyForPreview && asset ? <video muted preload="metadata" src={asset.viewUrl!} />
            : <span>{asset ? 'Очікує на завантаження' : 'Без медіа'}</span>}
      </div>
      <div className="memory-grid-body">
        <p className="memory-grid-date">{formatDate(memory.createdAt)}</p><h3>{memory.title}</h3><p>{memory.description}</p>
        <div><span className="media-kind">{mediaKind}</span><small>{asset ? `${asset.filename} · ` : ''}{memory.createdByEmail}</small>
          {asset?.status === 'READY' && asset.downloadUrl && <a className="download-link" href={asset.downloadUrl} download={asset.filename}>Завантажити</a>}
          {onDelete && <button type="button" className="danger-link" onClick={() => onDelete(memory)}>Видалити</button>}
        </div>
      </div>
    </article>;
  })}</div>;
}

function AlbumCard({ album, memories, onOpen }: { album: Album; memories: Memory[]; onOpen: () => void }) {
  const previews = memories.flatMap((memory) => memory.assets).filter((asset) => asset.status === 'READY' && asset.viewUrl);
  const primary = previews.find((asset) => asset.contentType.startsWith('image/')) ?? previews[0];
  return <button type="button" className="album-card" onClick={onOpen}><div className="album-primary">{primary?.contentType.startsWith('image/') ? <img src={primary.viewUrl!} alt="" /> : primary ? <video muted preload="metadata" src={primary.viewUrl!} /> : <span>Без медіа</span>}</div><div className="album-strip">{previews.slice(1, 5).map((asset) => <span key={asset.id}>{asset.contentType.startsWith('image/') ? <img src={asset.viewUrl!} alt="" /> : <video muted preload="metadata" src={asset.viewUrl!} />}</span>)}</div><div className="album-text"><strong>{album.name}</strong><small>{memories.length} спогадів</small></div></button>;
}

function Workspace({ session, onLogout, onUnauthorized }: { session: Session; onLogout: () => void; onUnauthorized: () => void }) {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [selectedCollectionId, setSelectedCollectionId] = useState<number>();
  const [memories, setMemories] = useState<Memory[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [selectedAlbumId, setSelectedAlbumId] = useState<number>();
  const [memoryView, setMemoryView] = useState<MemoryView>('LATEST');
  const [mediaTypeFilter, setMediaTypeFilter] = useState<MediaTypeFilter>('ALL');
  const [activeDialog, setActiveDialog] = useState<ActiveDialog>();
  const [memoryToDelete, setMemoryToDelete] = useState<Memory>();
  const [accessGrantToDelete, setAccessGrantToDelete] = useState<Collection['accessList'][number]>();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [title, setTitle] = useState(''); const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]); const fileInput = useRef<HTMLInputElement>(null);
  const [createAlbumForPackage, setCreateAlbumForPackage] = useState(true);
  const [saving, setSaving] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState(''); const [newCollectionDescription, setNewCollectionDescription] = useState('');
  const [accessEmail, setAccessEmail] = useState(''); const [accessPermission, setAccessPermission] = useState<'VIEW' | 'CONTRIBUTE'>('VIEW');
  const [role, setRole] = useState<'OWNER' | 'MEMBER'>('MEMBER');
  const [rolePermission, setRolePermission] = useState<'VIEW' | 'CONTRIBUTE'>('VIEW');

  const selected = collections.find((collection) => collection.id === selectedCollectionId);
  const filteredMemories = mediaTypeFilter === 'ALL' ? memories : memories.filter((memory) => hasMediaType(memory, mediaTypeFilter));
  const visibleMemories = selectedAlbumId ? filteredMemories.filter((memory) => memory.albumId === selectedAlbumId) : filteredMemories;
  const normalizedAccessEmail = accessEmail.trim().toLowerCase();
  const selectedAccessUser = users.find((user) => user.email.toLowerCase() === normalizedAccessEmail);
  const directAccess = selected?.accessList.find((grant) => grant.userEmail?.toLowerCase() === normalizedAccessEmail);
  const roleAccessCoveringUser = selectedAccessUser && selected?.accessList.find((grant) => grant.role === selectedAccessUser.role && permissionCovers(grant.permission, accessPermission));
  const userAccessBlockReason = !normalizedAccessEmail ? undefined
    : selected?.global ? 'Усі авторизовані користувачі вже мають перегляд і додавання у сімейній колекції.'
      : directAccess ? 'Для цього користувача вже є окремий запис доступу.'
        : selectedAccessUser && selected?.createdByEmail.toLowerCase() === normalizedAccessEmail ? 'Власник колекції вже має повний доступ.'
          : roleAccessCoveringUser ? `Доступ цього користувача вже покриває роль «${selectedAccessUser?.role === 'OWNER' ? 'Власник' : 'Учасник'}».`
            : undefined;
  const existingRoleAccess = selected?.accessList.find((grant) => grant.role === role);
  const roleAccessBlockReason = selected?.global ? 'Усі авторизовані користувачі вже мають доступ до сімейної колекції.'
    : existingRoleAccess ? 'Для цієї ролі вже налаштовано доступ.' : undefined;
  const closeDialog = () => { setActiveDialog(undefined); setMemoryToDelete(undefined); setAccessGrantToDelete(undefined); setError(undefined); };
  const handleRequestError = useCallback((reason: unknown, fallback: string) => {
    if (reason instanceof ApiError && reason.status === 401) {
      onUnauthorized();
      return;
    }
    setError(reason instanceof Error ? reason.message : fallback);
  }, [onUnauthorized]);
  const loadCollections = useCallback(async () => {
    const next = await api.listCollections(session.accessToken);
    setCollections(next);
    setSelectedCollectionId((current) => next.some((collection) => collection.id === current) ? current : next[0]?.id);
  }, [session.accessToken]);
  const loadMemories = useCallback(async (collectionId: number, preserveError = false) => {
    setLoading(true);
    try { setMemories(await api.listMemories(session.accessToken, collectionId)); if (!preserveError) setError(undefined); }
    catch (reason) { handleRequestError(reason, 'Не вдалося завантажити спогади.'); }
    finally { setLoading(false); }
  }, [handleRequestError, session.accessToken]);
  const loadAlbums = useCallback(async (collectionId: number) => { setAlbums(await api.listAlbums(session.accessToken, collectionId)); }, [session.accessToken]);

  useEffect(() => { void (async () => { try { await Promise.all([loadCollections(), api.listUsers(session.accessToken).then(setUsers)]); } catch (reason) { handleRequestError(reason, 'Не вдалося завантажити колекції.'); setLoading(false); } })(); }, [handleRequestError, loadCollections, session.accessToken]);
  useEffect(() => { if (selectedCollectionId) void loadMemories(selectedCollectionId); }, [loadMemories, selectedCollectionId]);
  useEffect(() => { if (selectedCollectionId) void loadAlbums(selectedCollectionId); }, [loadAlbums, selectedCollectionId]);

  async function createCollection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(undefined);
    try { const created = await api.createCollection(session.accessToken, newCollectionName, newCollectionDescription); await loadCollections(); setSelectedCollectionId(created.id); setNewCollectionName(''); setNewCollectionDescription(''); setActiveDialog(undefined); }
    catch (reason) { handleRequestError(reason, 'Не вдалося створити колекцію.'); }
    finally { setSaving(false); }
  }
  async function createMemory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return;
    if (files.some((file) => !file.type.startsWith('image/') && !file.type.startsWith('video/'))) { setError('До спогаду можна додавати лише зображення та відео.'); return; }
    setSaving(true); setError(undefined);
    try {
      const isPackage = files.length > 1;
      let albumId = selectedAlbumId;
      if (isPackage && createAlbumForPackage) {
        const album = await api.createAlbum(session.accessToken, selected.id, title, description);
        albumId = album.id;
        setSelectedAlbumId(album.id);
      }

      if (files.length === 0) {
        await api.createMemory(session.accessToken, selected.id, title, description, albumId);
      } else {
        for (const file of files) {
          const filenameWithoutExtension = file.name.replace(/\.[^/.]+$/, '') || file.name;
          const memoryTitle = isPackage ? `${title} — ${filenameWithoutExtension}` : title;
          const memory = await api.createMemory(session.accessToken, selected.id, memoryTitle, description, albumId);
          const upload = await api.createUpload(session.accessToken, selected.id, memory.id, file);
          await api.uploadFile(upload.uploadUrl, file);
          await api.completeUpload(session.accessToken, selected.id, memory.id, upload.assetId);
        }
      }
      setTitle(''); setDescription(''); setFiles([]); setCreateAlbumForPackage(true); if (fileInput.current) fileInput.current.value = '';
      await Promise.all([loadMemories(selected.id), loadAlbums(selected.id)]); setActiveDialog(undefined);
    } catch (reason) { handleRequestError(reason, 'Не вдалося зберегти спогад.'); await loadMemories(selected.id, true); }
    finally { setSaving(false); }
  }
  async function grantUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return; setSaving(true); setError(undefined);
    try { await api.grantUserAccess(session.accessToken, selected.id, accessEmail, accessPermission); setAccessEmail(''); await loadCollections(); setActiveDialog(undefined); }
    catch (reason) { handleRequestError(reason, 'Не вдалося надати доступ.'); }
    finally { setSaving(false); }
  }
  async function grantRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return; setSaving(true); setError(undefined);
    try { await api.grantRoleAccess(session.accessToken, selected.id, role, rolePermission); await loadCollections(); setActiveDialog(undefined); }
    catch (reason) { handleRequestError(reason, 'Не вдалося надати доступ.'); }
    finally { setSaving(false); }
  }
  function requestMemoryDeletion(memory: Memory) {
    setMemoryToDelete(memory);
    setActiveDialog('DELETE_MEMORY');
  }
  function requestAccessRevocation(grant: Collection['accessList'][number]) {
    setAccessGrantToDelete(grant);
    setActiveDialog('DELETE_ACCESS');
  }
  async function deleteMemory() {
    if (!selected || !memoryToDelete) return;
    setSaving(true); setError(undefined);
    try {
      const scrollPosition = window.scrollY;
      await api.deleteMemory(session.accessToken, selected.id, memoryToDelete.id);
      setMemories((current) => current.filter((memory) => memory.id !== memoryToDelete.id));
      setMemoryToDelete(undefined); setActiveDialog(undefined);
      requestAnimationFrame(() => window.scrollTo(0, scrollPosition));
    }
    catch (reason) { handleRequestError(reason, 'Не вдалося видалити спогад.'); }
    finally { setSaving(false); }
  }
  async function revokeAccess() {
    if (!selected || !accessGrantToDelete) return;
    setSaving(true); setError(undefined);
    try { await api.revokeAccess(session.accessToken, selected.id, accessGrantToDelete.id); await loadCollections(); setAccessGrantToDelete(undefined); setActiveDialog(undefined); }
    catch (reason) { handleRequestError(reason, 'Не вдалося прибрати доступ.'); }
    finally { setSaving(false); }
  }

  return <><main className="workspace">
    <header className="app-header"><div><p className="eyebrow">Gugum</p><h1>Сімейні спогади</h1></div><div className="account"><span>{session.email} · {session.role === 'OWNER' ? 'власник' : 'учасник'}</span><button className="secondary" onClick={onLogout}>Вийти</button></div></header>
    <section className="collection-layout">
      <aside className="collection-sidebar"><div className="section-heading"><h2>Колекції</h2><button type="button" className="icon-button" onClick={() => setActiveDialog('COLLECTION')} aria-label="Створити колекцію">+</button></div>
        <nav>{collections.map((collection) => <button key={collection.id} className={collection.id === selectedCollectionId ? 'collection-item selected' : 'collection-item'} onClick={() => setSelectedCollectionId(collection.id)}><strong>{collection.name}</strong><small>{collection.global ? 'Сімейна' : collection.canManage ? 'Ваша' : 'Надано доступ'}</small></button>)}</nav>
        <button type="button" className="secondary sidebar-action" onClick={() => setActiveDialog('COLLECTION')}>+ Нова колекція</button>
      </aside>
      <div className="collection-content">
        {!selected && !loading && error && <p className="form-error" role="alert">{error}</p>}
        {!selected && loading && <p className="muted">Завантажуємо колекції…</p>}
        {selected && <><section className="section-heading collection-title"><div><p className="eyebrow">{selected.global ? 'Спільна колекція' : 'Колекція'}</p><h2>{selected.name}</h2>{selected.description && <p className="muted">{selected.description}</p>}</div><button className="secondary" onClick={() => void loadMemories(selected.id)} disabled={loading}>Оновити</button></section>
          {selected.canContribute && <section className="action-banner"><div><p className="eyebrow">Новий спогад</p><h2>Збережіть момент</h2><p className="muted">Додайте фото, відео та короткий опис у спокійному окремому вікні.</p></div><button type="button" onClick={() => setActiveDialog('MEMORY')}>Додати спогад</button></section>}
          <section className="albums-section"><div className="section-heading"><div><p className="eyebrow">Альбоми</p><p className="muted">Створюються разом із пакетом кількох спогадів</p></div></div><div className="albums-grid"><button type="button" className={selectedAlbumId ? 'album-card' : 'album-card selected-album'} onClick={() => setSelectedAlbumId(undefined)}><div className="album-primary"><span>Усі</span></div><div className="album-strip" /><div className="album-text"><strong>Усі спогади</strong><small>{memories.length} спогадів</small></div></button>{albums.map((album) => <AlbumCard key={album.id} album={album} memories={memories.filter((memory) => memory.albumId === album.id)} onOpen={() => setSelectedAlbumId(album.id)} />)}</div></section>
          <section className="memory-feed" aria-label={`Спогади в колекції ${selected.name}`}>
            <div className="section-heading memories-heading">
              <div><p className="eyebrow">Огляд колекції</p><p className="muted">{loading ? 'Оновлюємо список…' : `У колекції: ${memories.length}`}</p></div>
              <div className="collection-overview-actions">{selected.canManage && <button type="button" className="secondary compact-action" onClick={() => setActiveDialog('ACCESS')}>Керувати доступом</button>}{!loading && <span className="memory-count">{memories.length}</span>}</div>
            </div>
            <div className="memory-view-controls">
              <div className="view-tabs" role="tablist" aria-label="Вигляд спогадів"><button type="button" role="tab" aria-selected={memoryView === 'LATEST'} className={memoryView === 'LATEST' ? 'active' : ''} onClick={() => setMemoryView('LATEST')}>Останні</button><button type="button" role="tab" aria-selected={memoryView === 'ALL'} className={memoryView === 'ALL' ? 'active' : ''} onClick={() => setMemoryView('ALL')}>Усі спогади</button></div>
              {memoryView === 'ALL' && <label className="media-filter">Тип медіа<select value={mediaTypeFilter} onChange={(event) => setMediaTypeFilter(event.target.value as MediaTypeFilter)}><option value="ALL">Усі типи</option><option value="IMAGE">Зображення</option><option value="VIDEO">Відео</option></select></label>}
            </div>
            {error && <p className="form-error" role="alert">{error}</p>}
            {loading ? <p className="muted">Завантажуємо спогади…</p> : visibleMemories.length === 0 ? <p className="empty-state">У вибраному альбомі ще немає спогадів.</p> : memoryView === 'LATEST' ? <div className="memory-list">{visibleMemories.slice(0, 5).map((memory) => <MemoryCard key={memory.id} memory={memory} onDelete={selected.canContribute ? requestMemoryDeletion : undefined} />)}</div> : <AllMemoriesGrid memories={visibleMemories} mediaTypeFilter={mediaTypeFilter} onDelete={selected.canContribute ? requestMemoryDeletion : undefined} />}
          </section>
        </>}
      </div>
    </section>
  </main>
    {activeDialog === 'COLLECTION' && <Dialog title="Нова колекція" onClose={closeDialog}><form onSubmit={createCollection} className="form-stack dialog-form"><p className="muted">Створіть окремий простір для приватних або тематичних спогадів. Ви зможете налаштувати доступ після створення.</p><label>Назва<input value={newCollectionName} onChange={(event) => setNewCollectionName(event.target.value)} required maxLength={255} autoFocus /></label><label>Опис<textarea value={newCollectionDescription} onChange={(event) => setNewCollectionDescription(event.target.value)} maxLength={1000} rows={3} /></label>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Скасувати</button><button type="submit" disabled={saving}>{saving ? 'Створюємо…' : 'Створити колекцію'}</button></div></form></Dialog>}
    {activeDialog === 'MEMORY' && selected && <Dialog title="Новий спогад" onClose={closeDialog}><form onSubmit={createMemory} className="form-stack dialog-form"><p className="muted">Спогад буде додано до колекції «{selected.name}».</p><label>Назва<input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={255} autoFocus /></label><label>Опис<textarea value={description} onChange={(event) => setDescription(event.target.value)} required maxLength={4000} rows={4} /></label><label className="file-input">Зображення або відео<input ref={fileInput} type="file" accept="image/*,video/*" multiple onChange={(event) => { const selectedFiles = Array.from(event.target.files ?? []); setFiles(selectedFiles); setCreateAlbumForPackage(selectedFiles.length > 1); }} /></label>{files.length > 0 && <p className="selected-files">Вибрано файлів: {files.length}</p>}{files.length > 1 && <label className="package-switch"><input type="checkbox" checked={createAlbumForPackage} onChange={(event) => setCreateAlbumForPackage(event.target.checked)} /><span><strong>Створити альбом для цього пакета</strong><small>Кожен файл буде окремим спогадом; назва й опис стануть даними альбому.</small></span></label>}{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Скасувати</button><button type="submit" disabled={saving}>{saving ? 'Завантажуємо медіа…' : files.length > 1 ? 'Зберегти спогади' : 'Зберегти спогад'}</button></div></form></Dialog>}
    {activeDialog === 'ACCESS' && selected && <Dialog title="Доступ до колекції" onClose={closeDialog}><div className="dialog-form"><p className="muted">Надайте перегляд або можливість додавати спогади. Зміни застосовуються одразу.</p><section className="current-access"><h3>Поточний доступ</h3><ul><li><strong>{selected.global ? 'Уся сім’я' : selected.createdByEmail}</strong> — {selected.global ? 'перегляд і додавання за замовчуванням' : 'власник колекції'}</li>{selected.accessList.map((grant) => <li className="current-access-grant" key={grant.id}><span><strong>{grant.userEmail ?? (grant.role === 'MEMBER' ? 'Усі учасники' : 'Усі власники')}</strong> — {permissionLabel(grant.permission)}</span><button type="button" className="danger-link" onClick={() => requestAccessRevocation(grant)}>Видалити</button></li>)}</ul></section><section className="dialog-access-section"><h3>Користувач за email</h3><form onSubmit={grantUser} className="form-stack"><label>Електронна пошта<input list="family-users" type="email" placeholder="user@example.com" value={accessEmail} onChange={(event) => setAccessEmail(event.target.value)} required autoFocus /></label><datalist id="family-users">{users.map((user) => <option key={user.id} value={user.email}>{user.role === 'OWNER' ? 'Власник' : 'Учасник'}</option>)}</datalist><label>Рівень доступу<select value={accessPermission} onChange={(event) => setAccessPermission(event.target.value as 'VIEW' | 'CONTRIBUTE')}><option value="VIEW">Лише перегляд</option><option value="CONTRIBUTE">Перегляд і додавання</option></select></label>{userAccessBlockReason && <p className="access-notice" role="status">{userAccessBlockReason}</p>}<button disabled={saving || Boolean(userAccessBlockReason)}>Додати користувача</button></form></section><section className="dialog-access-section"><h3>Роль</h3><form onSubmit={grantRole} className="form-stack"><label>Кому<select value={role} onChange={(event) => setRole(event.target.value as 'OWNER' | 'MEMBER')}><option value="MEMBER">Усі учасники</option><option value="OWNER">Усі власники</option></select></label><label>Рівень доступу<select value={rolePermission} onChange={(event) => setRolePermission(event.target.value as 'VIEW' | 'CONTRIBUTE')}><option value="VIEW">Лише перегляд</option><option value="CONTRIBUTE">Перегляд і додавання</option></select></label>{roleAccessBlockReason && <p className="access-notice" role="status">{roleAccessBlockReason}</p>}<button className="secondary" disabled={saving || Boolean(roleAccessBlockReason)}>Додати роль</button></form></section>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Готово</button></div></div></Dialog>}
    {activeDialog === 'DELETE_ACCESS' && accessGrantToDelete && <Dialog title="Прибрати доступ" onClose={closeDialog}><div className="dialog-form"><p>Прибрати право <strong>{permissionLabel(accessGrantToDelete.permission)}</strong> для <strong>{accessGrantToDelete.userEmail ?? (accessGrantToDelete.role === 'MEMBER' ? 'усіх учасників' : 'усіх власників')}</strong>?</p><p className="muted">Користувачі, які мають доступ через інші права, збережуть його.</p>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Скасувати</button><button type="button" className="danger-button" onClick={() => void revokeAccess()} disabled={saving}>{saving ? 'Видаляємо…' : 'Так, прибрати'}</button></div></div></Dialog>}
    {activeDialog === 'DELETE_MEMORY' && memoryToDelete && <Dialog title="Видалити спогад" onClose={closeDialog}><div className="dialog-form"><p>Видалити спогад <strong>«{memoryToDelete.title}»</strong>?</p><p className="muted">Буде видалено сам спогад і всі прикріплені до нього медіафайли. Цю дію неможливо скасувати.</p>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Скасувати</button><button type="button" className="danger-button" onClick={() => void deleteMemory()} disabled={saving}>{saving ? 'Видаляємо…' : 'Так, видалити'}</button></div></div></Dialog>}
  </>;
}

const App = () => {
  const [session, setSession] = useState<Session | null>(() => { const stored = localStorage.getItem(sessionStorageKey); return stored ? JSON.parse(stored) as Session : null; });
  const [loginNotice, setLoginNotice] = useState<string>();
  function login(nextSession: Session) { localStorage.setItem(sessionStorageKey, JSON.stringify(nextSession)); setLoginNotice(undefined); setSession(nextSession); }
  function logout() { localStorage.removeItem(sessionStorageKey); setLoginNotice(undefined); setSession(null); }
  const expireSession = useCallback(() => { localStorage.removeItem(sessionStorageKey); setLoginNotice('Сеанс завершився або доступ більше не дійсний. Увійдіть ще раз.'); setSession(null); }, []);
  return session ? <Workspace session={session} onLogout={logout} onUnauthorized={expireSession} /> : <Login onLogin={login} notice={loginNotice} />;
};
export default App;
