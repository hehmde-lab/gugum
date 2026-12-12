import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { api, setPlatformAuth, AuthMode, Album, AlbumSummary, AlbumSummaryPage, ApiError, Asset, Collection, DeletedMemory, EligibleUser, Memory, MemoryPreviewChunk, MemoryPreviewItem, Session, User } from './api';

const sessionStorageKey = 'gugum-session';
const navigationStorageKey = 'gugum-navigation';
const formatDate = (value: string) => new Intl.DateTimeFormat('uk-UA', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const formatMonthYear = (value: string) => new Intl.DateTimeFormat('uk-UA', { month: 'long', year: 'numeric' }).format(new Date(value));
const formatSize = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} МБ`;
const desktopAlbumsPerPage = 4;
const mobileViewportQuery = '(max-width: 700px)';
type MemoryView = 'LATEST' | 'ALL';
type MediaTypeFilter = 'ALL' | 'IMAGE' | 'VIDEO';
type ActiveDialog = 'MEMORY' | 'ALBUM' | 'COLLECTION' | 'ACCESS' | 'DELETED_MEMORIES' | 'DELETE_MEMORY' | 'DELETE_MEMORY_FROM_ALBUM' | 'DELETE_MEMORIES' | 'DELETE_ACCESS' | 'ALBUM_MEMBERSHIP' | 'BULK_ALBUM_MEMBERSHIP' | 'PERMANENTLY_DELETE_MEMORY' | 'PERMANENTLY_DELETE_MEMORIES' | undefined;
type MemoryTouchDrag = { memory: Memory; x: number; y: number };
type FeedContext = { collectionId: number; albumId?: number; mediaType: MediaTypeFilter };
type CachedFeed = { latest?: Memory[]; chunks: Map<string, MemoryPreviewChunk>; loadedCursors: string[] };
type AppArea = 'HUB' | 'MEMORIES' | 'ADMIN';
type SavedNavigation = {
  email: string;
  area: AppArea;
  collectionId?: number;
  albumId?: number;
  memoryView?: MemoryView;
  mediaTypeFilter?: MediaTypeFilter;
  albumPage?: number;
};

const appBasePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const appPath = (suffix = '') => `${appBasePath}${suffix}` || '/';
const isAdminLocation = () => window.location.pathname.replace(/\/$/, '') === appPath('/admin');

async function mapWithConcurrency<T>(items: readonly T[], concurrency: number, operation: (item: T) => Promise<void>) {
  let nextIndex = 0;
  let failed = false;
  const worker = async () => {
    while (!failed) {
      const itemIndex = nextIndex++;
      if (itemIndex >= items.length) return;
      try {
        await operation(items[itemIndex]);
      } catch (reason) {
        failed = true;
        throw reason;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
}

function readSavedNavigation(email: string | undefined): SavedNavigation | undefined {
  if (!email) return undefined;
  try {
    const value = JSON.parse(sessionStorage.getItem(navigationStorageKey) ?? '') as Partial<SavedNavigation>;
    if (value.email !== email || (value.area !== 'HUB' && value.area !== 'MEMORIES')) return undefined;
    return {
      email,
      area: value.area,
      collectionId: typeof value.collectionId === 'number' ? value.collectionId : undefined,
      albumId: typeof value.albumId === 'number' ? value.albumId : undefined,
      memoryView: value.memoryView === 'ALL' ? 'ALL' : 'LATEST',
      mediaTypeFilter: value.mediaTypeFilter === 'IMAGE' || value.mediaTypeFilter === 'VIDEO' ? value.mediaTypeFilter : 'ALL',
      albumPage: typeof value.albumPage === 'number' && value.albumPage >= 0 ? value.albumPage : 0,
    };
  } catch {
    return undefined;
  }
}

function saveNavigation(navigation: SavedNavigation) {
  sessionStorage.setItem(navigationStorageKey, JSON.stringify(navigation));
}

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(mobileViewportQuery).matches);

  useEffect(() => {
    const mediaQuery = window.matchMedia(mobileViewportQuery);
    const updateIsMobile = () => setIsMobile(mediaQuery.matches);
    mediaQuery.addEventListener('change', updateIsMobile);
    return () => mediaQuery.removeEventListener('change', updateIsMobile);
  }, []);

  return isMobile;
}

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
    <p className="eyebrow">Сімейні спогади</p><h1>З поверненням</h1>
    <p className="muted">Увійдіть, щоб переглядати та зберігати важливі сімейні моменти.</p>
    <form onSubmit={submit} className="form-stack">
      <label>Електронна пошта<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" /></label>
      <label>Пароль<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="current-password" /></label>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}<button type="submit" disabled={submitting}>{submitting ? 'Входимо…' : 'Увійти'}</button>
    </form>
  </section></main>;
}

function Dialog({ title, onClose, children, className }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  return <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className={className ? `dialog ${className}` : 'dialog'} role="dialog" aria-modal="true" aria-label={title}>
      <header className="dialog-header"><h2>{title}</h2><button type="button" className="dialog-close" onClick={onClose} aria-label="Закрити вікно">×</button></header>
      {children}
    </section>
  </div>;
}

function previewAsset(memory: Memory) {
  return memory.assets.find((asset) => asset.status === 'READY' && asset.previewUrl && asset.contentType.startsWith('image/'))
    ?? memory.assets.find((asset) => asset.status === 'READY' && asset.previewUrl);
}

function browseUrl(asset?: Asset) { return asset?.previewUrl ?? undefined; }

function mergeFocusedMemoryDetail(memory: Memory, detail: Memory): Memory {
  const previewByAssetId = new Map(memory.assets.map((asset) => [asset.id, asset]));
  return {
    ...detail,
    assets: detail.assets.map((detailAsset) => {
      const existingAsset = previewByAssetId.get(detailAsset.id);
      return existingAsset?.previewUrl ? {
        ...detailAsset,
        previewUrl: existingAsset.previewUrl,
        previewUrlExpiresAt: existingAsset.previewUrlExpiresAt,
      } : detailAsset;
    }),
  };
}

function permitsOriginalMediaPrefetch() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !connection?.saveData && connection?.effectiveType !== 'slow-2g' && connection?.effectiveType !== '2g';
}

function previewUrlIsStillValid(expiresAt: string | null) {
  return Boolean(expiresAt && new Date(expiresAt).getTime() > Date.now() + 30_000);
}

function retainPreviewUrl(previous: Memory | undefined, next: Memory): Memory {
  if (!previous) return next;
  const previousAssets = new Map(previous.assets.map((asset) => [asset.id, asset]));
  return {
    ...next,
    assets: next.assets.map((asset) => {
      const oldAsset = previousAssets.get(asset.id);
      return oldAsset?.previewUrl && previewUrlIsStillValid(oldAsset.previewUrlExpiresAt)
        ? { ...asset, previewUrl: oldAsset.previewUrl, previewUrlExpiresAt: oldAsset.previewUrlExpiresAt }
        : asset;
    }),
  };
}

function retainChunkPreviewUrls(previous: MemoryPreviewChunk | undefined, next: MemoryPreviewChunk): MemoryPreviewChunk {
  if (!previous) return next;
  const previousMemories = new Map(previous.items.map((item) => [item.memory.id, item.memory]));
  return { ...next, items: next.items.map((item) => ({ ...item, memory: retainPreviewUrl(previousMemories.get(item.memory.id), item.memory) })) };
}

function retainLatestPreviewUrls(previous: Memory[] | undefined, next: Memory[]) {
  if (!previous) return next;
  const previousMemories = new Map(previous.map((memory) => [memory.id, memory]));
  return next.map((memory) => retainPreviewUrl(previousMemories.get(memory.id), memory));
}

function retainAlbumPreviewUrls(previous: AlbumSummaryPage | undefined, next: AlbumSummaryPage): AlbumSummaryPage {
  if (!previous) return next;
  const previousAssets = new Map(previous.items.flatMap((album) => album.previews).map((asset) => [asset.assetId, asset]));
  return {
    ...next,
    items: next.items.map((album) => ({
      ...album,
      previews: album.previews.map((asset) => {
        const oldAsset = previousAssets.get(asset.assetId);
        return oldAsset?.viewUrl && previewUrlIsStillValid(oldAsset.expiresAt)
          ? { ...asset, viewUrl: oldAsset.viewUrl, expiresAt: oldAsset.expiresAt }
          : asset;
      }),
    })),
  };
}

function previewPlaceholder(asset?: Asset) {
  if (!asset) return 'Без медіа';
  if (asset.status === 'PENDING_UPLOAD') return 'Завантаження медіа…';
  if (asset.previewStatus === 'PENDING') return 'У черзі створення перегляду…';
  if (asset.previewStatus === 'PROCESSING') return 'Створюємо перегляд…';
  return 'Перегляд недоступний';
}

function DownloadIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4" width="13.5" height="11.5" rx="2.1" /><circle cx="7.2" cy="7.7" r="1.15" /><path d="m5.4 13 3.25-3.1 2.25 2.05 2.2-2.1 2.1 2.15" /><path d="M18.5 10.5v7m0 0 2.65-2.65m-2.65 2.65-2.65-2.65" /><path d="M14.7 20h6.1" /></svg>;
}

function DeleteIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4" width="13.5" height="11.5" rx="2.1" /><circle cx="7.2" cy="7.7" r="1.15" /><path d="m5.4 13 3.25-3.1 2.25 2.05 2.2-2.1 2.1 2.15" /><path d="m15.2 16.1 5.3 5.3m0-5.3-5.3 5.3" /></svg>;
}

function RestoreIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8V3m0 0h5M5 3l4.2 4.2A7 7 0 1 1 5.8 13" /><path d="M12 8v4l2.5 1.5" /></svg>;
}

function EraserIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.8 4.2 5 5a2 2 0 0 1 0 2.8l-6.5 6.5H6.2L3.5 15.8a2 2 0 0 1 0-2.8l8.5-8.8a2 2 0 0 1 2.8 0Z" /><path d="m8.7 18.5 5.2-5.2M12 21h8" /></svg>;
}

function DeletedMemoriesIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 7.5h15M9 3.5h6l1 2H8l1-2ZM6.5 7.5l.8 12h9.4l.8-12M10 11v5m4-5v5" /></svg>;
}

function DuplicateIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="7" width="11" height="13" rx="2" /><path d="M16 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3" /></svg>;
}

function ExpandIcon({ expanded }: { expanded: boolean }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true">{expanded
    ? <><path d="M9 4H4v5m0-5 6 6M15 20h5v-5m0 5-6-6" /></>
    : <><path d="M9 4H4v5m0-5 6 6M15 20h5v-5m0 5-6-6" transform="rotate(180 12 12)" /></>}</svg>;
}

function ClearSelectionIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg>;
}

function SelectAllIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2" /><path d="m7.5 12 3 3 6-6" /></svg>;
}

function AlbumMembershipIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h4l1.6 2h6.9a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2Z" /><path d="M12 10v6m-3-3h6" /></svg>;
}

function MediaUploadIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3m0 0L7.5 7.5M12 3l4.5 4.5M5 13.5v5.25c0 .69.56 1.25 1.25 1.25h11.5c.69 0 1.25-.56 1.25-1.25V13.5M4 13.5h16" /></svg>;
}

function LogoutIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 4H6.5A1.5 1.5 0 0 0 5 5.5v13A1.5 1.5 0 0 0 6.5 20H13M12 12h8m0 0-3-3m3 3-3 3" /></svg>;
}

function AccessIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3" /><path d="M3.5 20v-1.5A4.5 4.5 0 0 1 8 14h2a4.5 4.5 0 0 1 4.5 4.5V20M16 5.5a2.5 2.5 0 0 1 0 5M17 14.25A4 4 0 0 1 20.5 18v2" /></svg>;
}

function AddMemoryIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="13" height="12" rx="2" /><circle cx="7.5" cy="8.5" r="1" /><path d="m5.5 15 3.2-3 2.2 2 2-1.8 1.6 1.5M19 7v6m-3-3h6" /></svg>;
}

function MediaTypeIndicator({ asset }: { asset?: Asset }) {
  if (!asset) return null;
  const isImage = asset.contentType.startsWith('image/');
  const label = isImage ? 'Зображення' : asset.contentType.startsWith('video/') ? 'Відео' : 'Медіафайл';
  return <span className="media-type-indicator" role="img" aria-label={label} title={label}>
    {isImage
      ? <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="8.5" cy="9" r="1.5" /><path d="m5.5 17 4.7-4.6 3.1 3 2.3-2.2 2.8 3.8" /></svg>
      : <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="13" height="14" rx="2" /><path d="m16 10 4.5-2.5v9L16 14" /><path d="m8.5 9 4 3-4 3z" /></svg>}
  </span>;
}

function VideoPlayOverlay({ asset }: { asset?: Asset }) {
  if (!asset || asset.status !== 'READY' || !asset.previewUrl || !asset.contentType.startsWith('video/')) return null;
  return <span className="video-play-overlay" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m9 7 7 5-7 5z" /></svg></span>;
}

function MemoryPreview({ memory, asset, onOpen, onDownload, onDelete, selected, onToggleSelection, draggable, onDragStart }: { memory: Memory; asset?: Asset; onOpen: () => void; onDownload: (memory: Memory, asset: Asset) => void; onDelete?: () => void; selected?: boolean; onToggleSelection?: () => void; draggable?: boolean; onDragStart?: () => void }) {
  const displayedAsset = asset ?? previewAsset(memory);
  const readyForPreview = displayedAsset?.status === 'READY' && browseUrl(displayedAsset);
  const readyToDownload = displayedAsset?.status === 'READY';
  const useNativeDrag = draggable && !window.matchMedia('(hover: none), (pointer: coarse)').matches;
  const cardRef = useRef<HTMLElement>(null);
  const touchDrag = useRef<{ pointerId: number; x: number; y: number; timer?: number; active: boolean }>();
  const [isSending, setIsSending] = useState(false);
  const clearTouchDrag = () => { if (touchDrag.current?.timer) window.clearTimeout(touchDrag.current.timer); touchDrag.current = undefined; setIsSending(false); };
  useEffect(() => {
    const card = cardRef.current;
    const blockNativeScrollDuringDrag = (event: TouchEvent) => { if (touchDrag.current?.active) event.preventDefault(); };
    card?.addEventListener('touchmove', blockNativeScrollDuringDrag, { passive: false });
    return () => card?.removeEventListener('touchmove', blockNativeScrollDuringDrag);
  }, []);
  const beginTouchDrag = (event: React.PointerEvent<HTMLElement>) => {
    if (!draggable || event.pointerType !== 'touch' || (event.target as Element).closest('.memory-selection-toggle, .memory-preview-actions')) return;
    const card = event.currentTarget;
    const drag: NonNullable<typeof touchDrag.current> = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, active: false };
    drag.timer = window.setTimeout(() => {
      drag.active = true; drag.timer = undefined;
      setIsSending(true);
      if (!card.hasPointerCapture(event.pointerId)) card.setPointerCapture(event.pointerId);
      const detail: MemoryTouchDrag = { memory, x: drag.x, y: drag.y };
      window.dispatchEvent(new CustomEvent<Memory>('gugum-memory-drag', { detail: memory }));
      window.dispatchEvent(new CustomEvent<MemoryTouchDrag>('gugum-memory-touch-drag-start', { detail }));
    }, 380);
    touchDrag.current = drag;
  };
  const moveTouchDrag = (event: React.PointerEvent<HTMLElement>) => {
    const drag = touchDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.active) { if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 10) clearTouchDrag(); return; }
    event.preventDefault(); event.stopPropagation();
    window.dispatchEvent(new CustomEvent<MemoryTouchDrag>('gugum-memory-touch-drag-move', { detail: { memory, x: event.clientX, y: event.clientY } }));
  };
  const endTouchDrag = (event: React.PointerEvent<HTMLElement>, cancelled = false) => {
    const drag = touchDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.active) { event.preventDefault(); event.stopPropagation(); window.dispatchEvent(new CustomEvent<MemoryTouchDrag>('gugum-memory-touch-drag-end', { detail: { memory, x: event.clientX, y: event.clientY } })); }
    clearTouchDrag();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (cancelled) window.dispatchEvent(new Event('gugum-memory-drag-end'));
  };
  return <article ref={cardRef} className={`${draggable ? 'memory-preview-card draggable-memory' : 'memory-preview-card'}${isSending ? ' memory-is-sending' : ''}`} data-memory-created-at={memory.createdAt} draggable={useNativeDrag} onContextMenu={(event) => { if (draggable) event.preventDefault(); }} onPointerDown={beginTouchDrag} onPointerMove={moveTouchDrag} onPointerUp={endTouchDrag} onPointerCancel={(event) => endTouchDrag(event, true)} onDragStart={(event) => { setIsSending(true); const dragImage = document.createElement('canvas'); dragImage.width = 1; dragImage.height = 1; event.dataTransfer.setDragImage(dragImage, 0, 0); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', String(memory.id)); window.dispatchEvent(new CustomEvent<Memory>('gugum-memory-drag', { detail: memory })); window.dispatchEvent(new CustomEvent<MemoryTouchDrag>('gugum-memory-drag-preview', { detail: { memory, x: event.clientX, y: event.clientY } })); onDragStart?.(); }} onDragEnd={() => { setIsSending(false); window.dispatchEvent(new Event('gugum-memory-drag-end')); }}>
    {onToggleSelection && <button type="button" className={selected ? 'memory-selection-toggle selected' : 'memory-selection-toggle'} onClick={(event) => { event.stopPropagation(); onToggleSelection(); }} aria-label={selected ? `Прибрати спогад ${memory.title} з вибраних` : `Додати спогад ${memory.title} до вибраних`} aria-pressed={selected} title={selected ? 'Прибрати з вибраних' : 'Вибрати спогад'}><span aria-hidden="true">✓</span></button>}
    <button type="button" className="memory-preview-open" onClick={onOpen} aria-label={`Відкрити спогад ${memory.title}`}>
      <span className="memory-preview-image">
      {readyForPreview && displayedAsset ? <img src={browseUrl(displayedAsset)} alt="" loading="lazy" decoding="async" />
          : <span>{previewPlaceholder(displayedAsset)}</span>}
      <MediaTypeIndicator asset={displayedAsset} />
      <VideoPlayOverlay asset={displayedAsset} />
      </span>
      <span className="memory-preview-body"><span className="memory-preview-title">{memory.title}</span><span className="memory-preview-date">{formatDate(memory.createdAt)}</span></span>
    </button>
    {(readyToDownload || onDelete) && <div className="memory-preview-actions">
      {readyToDownload && displayedAsset && <button type="button" className="memory-preview-action" onClick={() => onDownload(memory, displayedAsset)} aria-label={`Завантажити ${displayedAsset.filename}`} title="Завантажити"><DownloadIcon /></button>}
      {onDelete && <button type="button" className="memory-preview-action delete" onClick={onDelete} aria-label={`Видалити спогад ${memory.title}`} title="Видалити"><DeleteIcon /></button>}
    </div>}
  </article>;
}

function MemoryUpdate({ memory, onOpen }: { memory: Memory; onOpen: () => void }) {
  const displayedAsset = previewAsset(memory);
  const readyForPreview = displayedAsset?.status === 'READY' && browseUrl(displayedAsset);
  return <button type="button" className="memory-preview-card memory-update" onClick={onOpen} aria-label={`Відкрити спогад ${memory.title}`}>
    <span className="memory-preview-image">
      {readyForPreview && displayedAsset ? <img src={browseUrl(displayedAsset)} alt="" loading="lazy" decoding="async" />
          : <span>{previewPlaceholder(displayedAsset)}</span>}
      <MediaTypeIndicator asset={displayedAsset} />
      <VideoPlayOverlay asset={displayedAsset} />
    </span>
    <span className="memory-preview-body"><span className="memory-preview-title">{memory.title}</span><span className="memory-update-meta">{formatDate(memory.createdAt)} · {memory.createdByEmail}</span>{memory.description && <span className="memory-update-description">{memory.description}</span>}</span>
  </button>;
}

function MemoryList({ memories, onOpen }: { memories: Memory[]; onOpen: (memory: Memory) => void }) {
  return <div className="memory-list">{memories.map((memory) => <MemoryUpdate key={memory.id} memory={memory} onOpen={() => onOpen(memory)} />)}</div>;
}

function MemoryGrid({ items, onOpen, onDownload, canDelete, onDelete, selectedMemoryIds, onToggleSelection, onDragMemory, hasMore, loadingMore, loadError, onNearEnd, onRetry }: { items: { memory: Memory; asset?: Asset }[]; onOpen: (memory: Memory, asset?: Asset) => void; onDownload: (memory: Memory, asset: Asset) => void; canDelete: boolean; onDelete: (memory: Memory) => void; selectedMemoryIds: Set<number>; onToggleSelection: (memoryId: number) => void; onDragMemory?: (memory: Memory) => void; hasMore?: boolean; loadingMore?: boolean; loadError?: string; onNearEnd?: () => void; onRetry?: () => void }) {
  const gridRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);
  const dragStart = useRef<{ pointerId: number; x: number; y: number } | undefined>(undefined);
  const sliderDrag = useRef<number | undefined>(undefined);
  const didSwipe = useRef(false);
  const sliderHideTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [sliderVisible, setSliderVisible] = useState(false);
  const [visiblePeriod, setVisiblePeriod] = useState('');
  const [sliderMetrics, setSliderMetrics] = useState({ progress: 0, thumbSize: 1 });

  const revealSlider = () => {
    setSliderVisible(true);
    if (sliderHideTimeout.current) clearTimeout(sliderHideTimeout.current);
    sliderHideTimeout.current = setTimeout(() => setSliderVisible(false), 1600);
  };

  useEffect(() => () => {
    if (sliderHideTimeout.current) clearTimeout(sliderHideTimeout.current);
  }, []);

  const scrollByPage = (direction: number, behavior: ScrollBehavior = 'smooth') => {
    const grid = gridRef.current;
    if (!grid) return;
    const nextScrollTop = Math.max(0, Math.min(grid.scrollTop + grid.clientHeight * direction, grid.scrollHeight - grid.clientHeight));
    if (nextScrollTop === grid.scrollTop) return;
    revealSlider();
    grid.scrollTo({ top: nextScrollTop, behavior });
  };

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;

    const handleWheelEvent = (event: WheelEvent) => {
      event.preventDefault();
      const direction = event.deltaY > 0 ? 1 : -1;
      scrollByPage(direction, 'auto');
    };

    grid.addEventListener('wheel', handleWheelEvent, { passive: false });
    return () => grid.removeEventListener('wheel', handleWheelEvent);
  }, []);

  const updateVisiblePeriod = () => {
    const grid = gridRef.current;
    if (!grid) return;
    const gridTop = grid.getBoundingClientRect().top;
    const visibleMemory = Array.from(grid.querySelectorAll<HTMLElement>('[data-memory-created-at]'))
      .find((memory) => memory.getBoundingClientRect().bottom > gridTop + 4);
    if (visibleMemory?.dataset.memoryCreatedAt) setVisiblePeriod(formatMonthYear(visibleMemory.dataset.memoryCreatedAt));
  };

  const updateSliderMetrics = () => {
    const grid = gridRef.current;
    if (!grid) return;
    const maximumScrollTop = Math.max(0, grid.scrollHeight - grid.clientHeight);
    const thumbSize = maximumScrollTop === 0 ? 1 : Math.max(.12, grid.clientHeight / grid.scrollHeight);
    const progress = maximumScrollTop === 0 ? 0 : grid.scrollTop / maximumScrollTop;
    setSliderMetrics((current) => Math.abs(current.progress - progress) < .001 && Math.abs(current.thumbSize - thumbSize) < .001 ? current : { progress, thumbSize });
  };

  const scrollToSliderPosition = (clientY: number) => {
    const grid = gridRef.current;
    const slider = sliderRef.current;
    if (!grid || !slider) return;
    const maximumScrollTop = Math.max(0, grid.scrollHeight - grid.clientHeight);
    if (maximumScrollTop === 0) return;
    const bounds = slider.getBoundingClientRect();
    const progress = Math.max(0, Math.min(1, (clientY - bounds.top) / bounds.height));
    grid.scrollTo({ top: progress * maximumScrollTop, behavior: 'auto' });
  };

  useEffect(() => {
    updateVisiblePeriod();
    updateSliderMetrics();
  }, [items]);

  const handleGridScroll = () => {
    const grid = gridRef.current;
    if (!grid) return;
    revealSlider();
    updateVisiblePeriod();
    updateSliderMetrics();
    if (hasMore && !loadingMore && !loadError && grid.scrollHeight - grid.scrollTop - grid.clientHeight <= grid.clientHeight) onNearEnd?.();
  };
  return <div className="memory-grid-window" onPointerDown={(event) => { if (!event.isPrimary) return; didSwipe.current = false; dragStart.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }; }} onPointerUp={(event) => { const start = dragStart.current; dragStart.current = undefined; if (!start || start.pointerId !== event.pointerId) return; const horizontalDistance = event.clientX - start.x; if (Math.abs(horizontalDistance) < 48 || Math.abs(horizontalDistance) < Math.abs(event.clientY - start.y)) return; didSwipe.current = true; scrollByPage(horizontalDistance > 0 ? -1 : 1); }} onPointerCancel={() => { dragStart.current = undefined; }} onClickCapture={(event) => { if (!didSwipe.current) return; event.preventDefault(); event.stopPropagation(); didSwipe.current = false; }}>
    <div className="all-memories-grid memory-grid-page" ref={gridRef} onScroll={handleGridScroll}>{items.map(({ memory, asset }) => <MemoryPreview key={asset?.id ?? `memory-${memory.id}`} memory={memory} asset={asset} onOpen={() => onOpen(memory, asset)} onDownload={onDownload} onDelete={canDelete ? () => onDelete(memory) : undefined} selected={selectedMemoryIds.has(memory.id)} onToggleSelection={() => onToggleSelection(memory.id)} draggable={canDelete} onDragStart={() => onDragMemory?.(memory)} />)}{loadingMore && Array.from({ length: 12 }, (_, index) => <span className="memory-loading-placeholder" key={`loading-${index}`} aria-hidden="true" />)}{loadError && <div className="memory-feed-retry"><span>{loadError}</span><button type="button" onClick={onRetry}>Повторити</button></div>}</div>
    {sliderMetrics.thumbSize < 1 && <div ref={sliderRef} className={sliderVisible ? 'memory-grid-slider is-visible' : 'memory-grid-slider'} onPointerDown={(event) => { event.stopPropagation(); sliderDrag.current = event.pointerId; event.currentTarget.setPointerCapture(event.pointerId); revealSlider(); scrollToSliderPosition(event.clientY); }} onPointerMove={(event) => { if (sliderDrag.current === event.pointerId) scrollToSliderPosition(event.clientY); }} onPointerUp={(event) => { if (sliderDrag.current === event.pointerId) { sliderDrag.current = undefined; event.currentTarget.releasePointerCapture(event.pointerId); } }} onPointerCancel={() => { sliderDrag.current = undefined; }} aria-label="Прокрутити спогади">
      <span className="memory-grid-scroll-thumb" style={{ top: `${sliderMetrics.progress * (1 - sliderMetrics.thumbSize) * 100}%`, height: `${sliderMetrics.thumbSize * 100}%` }} />
      {visiblePeriod && <span className="memory-grid-scroll-label" style={{ top: `${8 + sliderMetrics.progress * 84}%` }} aria-live="polite">{visiblePeriod}</span>}
    </div>}
  </div>;
}

function MemoryViewer({ memory, memories, albumName, position, selectedAssetId, canEdit, canDelete, onClose, onSelectMemory, onRequestNextMemory, onOriginalLoaded, onRefreshAsset, onUpdate, onDownload, onDelete }: { memory: Memory; memories: Memory[]; albumName?: string; position?: { current: number; total: number }; selectedAssetId?: string; canEdit: boolean; canDelete: boolean; onClose: () => void; onSelectMemory: (memory: Memory, asset?: Asset) => void; onRequestNextMemory?: (memory: Memory) => void; onOriginalLoaded: (memory: Memory) => void; onRefreshAsset: (memory: Memory, asset: Asset) => void; onUpdate: (title: string, description: string) => Promise<void>; onDownload: (memory: Memory, asset: Asset) => void; onDelete: () => void }) {
  const [imageZoom, setImageZoom] = useState(1);
  const [zoomOrigin, setZoomOrigin] = useState({ x: 50, y: 50 });
  const [imagePan, setImagePan] = useState({ x: 0, y: 0 });
  const [title, setTitle] = useState(memory.title);
  const [description, setDescription] = useState(memory.description ?? '');
  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState<string>();
  const [immersiveView, setImmersiveView] = useState(false);
  const [originalImageLoaded, setOriginalImageLoaded] = useState(false);
  const descriptionInput = useRef<HTMLTextAreaElement>(null);
  const activeMedia = useRef<HTMLDivElement>(null);
  const fullImage = useRef<HTMLImageElement>(null);
  const originalImageLoadNotified = useRef(false);
  const touchPoints = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number }>();
  const imageDrag = useRef<{ pointerId: number; x: number; y: number; panX: number; panY: number }>();
  const memorySwipe = useRef<{ pointerId: number; x: number; y: number }>();
  const [swipeOffset, setSwipeOffset] = useState(0);
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  useEffect(() => { setImageZoom(1); setZoomOrigin({ x: 50, y: 50 }); setImagePan({ x: 0, y: 0 }); memorySwipe.current = undefined; setSwipeOffset(0); }, [memory.id, selectedAssetId]);
  useEffect(() => { if (immersiveView) { setImageZoom(1); setImagePan({ x: 0, y: 0 }); } }, [immersiveView]);
  useEffect(() => { setTitle(memory.title); setDescription(memory.description ?? ''); setDetailsError(undefined); setImmersiveView(false); }, [memory.id]);
  useEffect(() => { resizeDescription(); }, [description]);

  const readyAssets = memory.assets.filter((asset) => asset.status === 'READY');
  const activeAsset = readyAssets.find((asset) => asset.id === selectedAssetId) ?? readyAssets.find((asset) => asset.viewUrl) ?? readyAssets[0];
  useEffect(() => { originalImageLoadNotified.current = false; setOriginalImageLoaded(false); }, [memory.id, selectedAssetId, activeAsset?.viewUrl]);
  const selectedMemoryIndex = memories.findIndex((candidate) => candidate.id === memory.id);
  const previousMemory = selectedMemoryIndex > 0 ? memories[selectedMemoryIndex - 1] : undefined;
  const nextMemory = selectedMemoryIndex >= 0 && selectedMemoryIndex < memories.length - 1 ? memories[selectedMemoryIndex + 1] : undefined;
  const constrainImagePan = (pan: { x: number; y: number }, zoom: number) => {
    const container = activeMedia.current;
    const image = fullImage.current;
    if (!container || !image?.naturalWidth || !image.naturalHeight) return pan;
    const scale = Math.min(container.clientWidth / image.naturalWidth, container.clientHeight / image.naturalHeight);
    const width = image.naturalWidth * scale * zoom;
    const height = image.naturalHeight * scale * zoom;
    const maxX = Math.max(0, (width - container.clientWidth) / 2);
    const maxY = Math.max(0, (height - container.clientHeight) / 2);
    return { x: Math.min(maxX, Math.max(-maxX, pan.x)), y: Math.min(maxY, Math.max(-maxY, pan.y)) };
  };
  const setBoundedZoom = (zoom: number) => {
    const boundedZoom = Math.min(3, Math.max(1, zoom));
    setImageZoom(boundedZoom);
    setImagePan((current) => boundedZoom === 1 ? { x: 0, y: 0 } : constrainImagePan(current, boundedZoom));
  };
  const setZoomOriginAt = (element: HTMLDivElement, clientX: number, clientY: number) => {
    const bounds = element.getBoundingClientRect();
    setZoomOrigin({ x: Math.min(100, Math.max(0, (clientX - bounds.left) / bounds.width * 100)), y: Math.min(100, Math.max(0, (clientY - bounds.top) / bounds.height * 100)) });
  };
  useEffect(() => {
    const element = activeMedia.current;
    if (!element || !activeAsset?.contentType.startsWith('image/')) return;
    const zoomWithWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setZoomOriginAt(element, event.clientX, event.clientY);
      setImageZoom((currentZoom) => {
        const nextZoom = Math.min(3, Math.max(1, currentZoom + (event.deltaY < 0 ? .15 : -.15)));
        setImagePan((currentPan) => nextZoom === 1 ? { x: 0, y: 0 } : constrainImagePan(currentPan, nextZoom));
        return nextZoom;
      });
    };
    element.addEventListener('wheel', zoomWithWheel, { passive: false });
    return () => element.removeEventListener('wheel', zoomWithWheel);
  }, [activeAsset?.contentType, activeAsset?.id]);
  const pinchDistance = () => {
    const [first, second] = Array.from(touchPoints.current.values());
    return first && second ? Math.hypot(second.x - first.x, second.y - first.y) : undefined;
  };
  const startTouchZoom = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'touch') return;
    touchPoints.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture(event.pointerId);
    const distance = pinchDistance();
    if (distance) { pinch.current = { distance, zoom: imageZoom }; imageDrag.current = undefined; }
  };
  const moveTouchZoom = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'touch' || !touchPoints.current.has(event.pointerId)) return;
    touchPoints.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const distance = pinchDistance();
    if (distance && pinch.current) {
      const [first, second] = Array.from(touchPoints.current.values());
      if (first && second) setZoomOriginAt(event.currentTarget, (first.x + second.x) / 2, (first.y + second.y) / 2);
      setBoundedZoom(pinch.current.zoom * distance / pinch.current.distance);
    }
  };
  const endTouchZoom = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'touch') return;
    touchPoints.current.delete(event.pointerId);
    if (touchPoints.current.size < 2) pinch.current = undefined;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const startImageDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (imageZoom === 1 || (event.pointerType === 'touch' && touchPoints.current.size !== 1)) return;
    imageDrag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, panX: imagePan.x, panY: imagePan.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveImageDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = imageDrag.current;
    if (!drag || drag.pointerId !== event.pointerId || (event.pointerType === 'touch' && touchPoints.current.size > 1)) return;
    setImagePan(constrainImagePan({ x: drag.panX + event.clientX - drag.x, y: drag.panY + event.clientY - drag.y }, imageZoom));
  };
  const endImageDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (imageDrag.current?.pointerId === event.pointerId) imageDrag.current = undefined;
  };
  const startMemorySwipe = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'touch' || window.matchMedia('(max-width: 700px)').matches === false) return;
    if (touchPoints.current.size !== 1 || imageZoom !== 1) {
      memorySwipe.current = undefined;
      setSwipeOffset(0);
      return;
    }
    memorySwipe.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const moveMemorySwipe = (event: React.PointerEvent<HTMLDivElement>) => {
    const swipe = memorySwipe.current;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    if (touchPoints.current.size !== 1 || imageZoom !== 1) {
      memorySwipe.current = undefined;
      setSwipeOffset(0);
      return;
    }
    const horizontalDistance = event.clientX - swipe.x;
    if (Math.abs(horizontalDistance) <= Math.abs(event.clientY - swipe.y)) return;
    setSwipeOffset(Math.max(-88, Math.min(88, horizontalDistance)));
  };
  const endMemorySwipe = (event: React.PointerEvent<HTMLDivElement>) => {
    const swipe = memorySwipe.current;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    memorySwipe.current = undefined;
    const horizontalDistance = event.clientX - swipe.x;
    const threshold = Math.min(96, event.currentTarget.clientWidth * .18);
    const isHorizontalSwipe = Math.abs(horizontalDistance) >= threshold
      && Math.abs(horizontalDistance) > Math.abs(event.clientY - swipe.y);
    setSwipeOffset(0);
    if (!isHorizontalSwipe || imageZoom !== 1) return;
    if (horizontalDistance > 0 && previousMemory) onSelectMemory(previousMemory, previewAsset(previousMemory));
    if (horizontalDistance < 0) {
      if (nextMemory) onSelectMemory(nextMemory, previewAsset(nextMemory));
      else onRequestNextMemory?.(memory);
    }
  };
  const activeMediaClassName = swipeOffset === 0 ? 'memory-viewer-active-media' : 'memory-viewer-active-media is-swiping';
  const activeMediaStyle = { '--viewer-swipe-offset': `${swipeOffset}px` } as React.CSSProperties;
  const markOriginalImageLoaded = () => {
    if (originalImageLoadNotified.current) return;
    originalImageLoadNotified.current = true;
    setOriginalImageLoaded(true);
    onOriginalLoaded(memory);
  };
  function resizeDescription(element = descriptionInput.current) {
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${element.scrollHeight}px`;
  }
  const saveDetails = async () => {
    if (!canEdit || (title === memory.title && description === (memory.description ?? ''))) return;
    if (!title.trim()) { setDetailsError('Назва спогаду не може бути порожньою.'); return; }
    setSavingDetails(true); setDetailsError(undefined);
    try { await onUpdate(title, description); }
    catch (reason) { setDetailsError(reason instanceof Error ? reason.message : 'Не вдалося оновити спогад.'); }
    finally { setSavingDetails(false); }
  };
  return <div className="memory-viewer-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className={immersiveView ? 'memory-viewer immersive' : 'memory-viewer'} role="dialog" aria-modal="true" aria-label={`Спогад ${memory.title}`}>
      {browseUrl(activeAsset) && <div className="memory-viewer-background" aria-hidden="true"><img src={browseUrl(activeAsset)} alt="" /></div>}
      {position && <div className="memory-viewer-position" aria-label={`Спогад ${position.current} з ${position.total} в альбомі`}><strong>{position.current}</strong><i>/</i><b>{position.total}</b></div>}
      <button type="button" className="memory-viewer-immersive-toggle" onClick={() => setImmersiveView((current) => !current)} aria-label={immersiveView ? 'Повернути деталі спогаду' : 'Переглянути зображення без деталей'} title={immersiveView ? 'Повернути деталі' : 'На весь екран'}><ExpandIcon expanded={immersiveView} /></button>
      <button type="button" className="memory-viewer-close" onClick={onClose} aria-label="Закрити перегляд спогаду">×</button>
      <div className="memory-viewer-content">
        <div className="memory-viewer-media" onPointerDown={startMemorySwipe} onPointerMove={moveMemorySwipe} onPointerUp={endMemorySwipe} onPointerCancel={() => { memorySwipe.current = undefined; setSwipeOffset(0); }}>
          {previousMemory && <div className="memory-viewer-adjacent previous" aria-hidden="true">{browseUrl(previewAsset(previousMemory)) ? <img src={browseUrl(previewAsset(previousMemory))} alt="" /> : <span />}</div>}
          {activeAsset?.contentType.startsWith('image/') && activeAsset.viewUrl ? <div ref={activeMedia} className={activeMediaClassName} style={activeMediaStyle} aria-label="Масштабування зображення коліщатком миші або жестом двома пальцями" onPointerDown={(event) => { startTouchZoom(event); startImageDrag(event); }} onPointerMove={(event) => { moveTouchZoom(event); moveImageDrag(event); }} onPointerUp={(event) => { endTouchZoom(event); endImageDrag(event); }} onPointerCancel={(event) => { endTouchZoom(event); endImageDrag(event); }}>
            {!originalImageLoaded && activeAsset.previewUrl && <img className="memory-viewer-original-preload" src={activeAsset.viewUrl} alt="" aria-hidden="true" onLoad={markOriginalImageLoaded} onError={() => onRefreshAsset(memory, activeAsset)} />}
            <img ref={fullImage} className="memory-viewer-full-image is-loaded" draggable={false} src={!originalImageLoaded && activeAsset.previewUrl ? activeAsset.previewUrl : activeAsset.viewUrl} alt={activeAsset.filename} decoding="async" onLoad={() => { if (!activeAsset.previewUrl || originalImageLoaded) markOriginalImageLoaded(); }} onError={() => onRefreshAsset(memory, activeAsset)} style={{ cursor: imageZoom > 1 ? 'grab' : 'zoom-in', transform: `translate(${imagePan.x}px, ${imagePan.y}px) scale(${imageZoom})`, transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%` }} />
          </div>
            : activeAsset?.viewUrl ? <div className={activeMediaClassName} style={activeMediaStyle}><video className="memory-viewer-full-video" controls autoPlay playsInline preload="metadata" src={activeAsset.viewUrl} onError={() => onRefreshAsset(memory, activeAsset)} /></div>
              : <div className="memory-viewer-empty">У цьому спогаді ще немає готового медіа.</div>}
          {nextMemory && <div className="memory-viewer-adjacent next" aria-hidden="true">{browseUrl(previewAsset(nextMemory)) ? <img src={browseUrl(previewAsset(nextMemory))} alt="" /> : <span />}</div>}
          {previousMemory && <button type="button" className="memory-viewer-nav previous" onClick={() => onSelectMemory(previousMemory, previewAsset(previousMemory))} aria-label="Попередній спогад">‹</button>}
          {nextMemory && <button type="button" className="memory-viewer-nav next" onClick={() => onSelectMemory(nextMemory, previewAsset(nextMemory))} aria-label="Наступний спогад">›</button>}
        </div>
        <div className="memory-viewer-details">
          <p className="eyebrow">Спогад</p>{canEdit ? <input className="memory-viewer-title-input" value={title} onChange={(event) => setTitle(event.target.value)} onBlur={() => void saveDetails()} maxLength={255} required disabled={savingDetails} aria-label="Назва спогаду" /> : <h2>{memory.title}</h2>}<p className="memory-viewer-date">{formatDate(memory.createdAt)} · {memory.createdByEmail}</p>
          {albumName && <p className="memory-viewer-album">Альбом: {albumName}</p>}
          {canEdit ? <textarea ref={descriptionInput} className="memory-viewer-note memory-viewer-description-input" value={description} onChange={(event) => { setDescription(event.target.value); resizeDescription(event.currentTarget); }} onBlur={() => void saveDetails()} maxLength={4000} rows={4} placeholder="Напишіть теплий спогад…" disabled={savingDetails} aria-label="Опис спогаду" /> : memory.description && <p className="memory-viewer-note memory-viewer-description">{memory.description}</p>}
          {canEdit && <p className="memory-viewer-save-status" aria-live="polite">{detailsError ?? (savingDetails ? 'Зберігаємо зміни…' : 'Зміни зберігаються після переходу з поля.')}</p>}
          {activeAsset && <div className="memory-viewer-file"><span>{activeAsset.filename} · {formatSize(activeAsset.sizeBytes)}</span></div>}
          {readyAssets.length > 1 && <div className="memory-viewer-assets" aria-label="Прикріплені медіафайли">{readyAssets.map((asset) => <button type="button" key={asset.id} className={asset.id === activeAsset?.id ? 'active' : ''} onClick={() => onSelectMemory(memory, asset)} aria-label={`Відкрити ${asset.filename}`}>{browseUrl(asset) ? <img src={browseUrl(asset)} alt="" loading="lazy" decoding="async" /> : <MediaTypeIndicator asset={asset} />}</button>)}</div>}
          {(activeAsset?.status === 'READY' || canDelete) && <div className="memory-viewer-actions" aria-label="Дії зі спогадом">
            {activeAsset?.status === 'READY' && <button type="button" className="memory-viewer-action" onClick={() => onDownload(memory, activeAsset)} aria-label={`Зберегти ${activeAsset.filename}`} title="Зберегти файл"><DuplicateIcon /><span>Зберегти</span></button>}
            {canDelete && <button type="button" className="memory-viewer-action delete" onClick={onDelete} aria-label="Видалити спогад" title="Видалити спогад"><EraserIcon /><span>Стерти</span></button>}
          </div>}
        </div>
      </div>
    </section>
  </div>;
}

function permissionCovers(existing: 'VIEW' | 'CONTRIBUTE', requested: 'VIEW' | 'CONTRIBUTE') {
  return existing === 'CONTRIBUTE' || existing === requested;
}

function permissionLabel(permission: 'VIEW' | 'CONTRIBUTE') {
  return permission === 'CONTRIBUTE' ? 'перегляд і додавання' : 'лише перегляд';
}

function AlbumCard({ album, selected, allSelected, onOpen }: { album: AlbumSummary; selected: boolean; allSelected: boolean; onOpen: () => void }) {
  const [receivingDrop, setReceivingDrop] = useState(false);
  const isNoAlbum = album.noAlbum;
  const previews = album.previews;
  const primary = previews.find((asset) => asset.contentType.startsWith('image/')) ?? previews[0];
  return <button type="button" data-album-id={album.id} className={`${selected || allSelected ? 'album-card selected-album' : 'album-card'}${isNoAlbum ? ' no-album-card' : ''} drop-target${receivingDrop ? ' receiving-drop' : ''}`} onClick={onOpen} aria-pressed={selected || allSelected} onDragEnter={(event) => { event.preventDefault(); setReceivingDrop(true); }} onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setReceivingDrop(true); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setReceivingDrop(false); }} onDrop={(event) => { event.preventDefault(); setReceivingDrop(false); window.dispatchEvent(new CustomEvent<Album>('gugum-album-drop', { detail: album })); }}>
    <div className="album-cover">
      <span className="album-folder-tab" aria-hidden="true">{isNoAlbum ? 'БЕЗ АЛЬБОМУ' : 'АЛЬБОМ'}</span>
      <div className="album-primary">{primary?.viewUrl ? <img src={primary.viewUrl} alt="" loading="lazy" decoding="async" /> : <span>Без медіа</span>}</div>
      <div className="album-strip">{previews.slice(1, 5).map((asset) => <span key={asset.assetId}>{asset.viewUrl && <img src={asset.viewUrl} alt="" loading="lazy" decoding="async" />}</span>)}</div>
      <span className="album-memory-count">{album.activeMemoryCount}</span>
      {isNoAlbum && <span className="no-album-badge">Вільні спогади</span>}
      <span className="album-letter-slot" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 7.5h16v10H4z" /><path d="m4 8 8 6 8-6" /><path d="M12 14v5" /></svg><span>Відпустіть листа тут</span></span>
    </div>
    <div className="album-text"><strong>{album.name}</strong><small>Добірка спогадів</small>{selected && <span className="selected-album-label">Переглядаєте цей альбом</span>}</div>
  </button>;
}

function CollectionSlider({ collections, selectedCollectionId, onSelect }: { collections: Collection[]; selectedCollectionId?: number; onSelect: (collectionId: number) => void }) {
  const listRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const sliderDrag = useRef<{ pointerId: number; startPosition: number; startScroll: number }>();
  const [scrollProgress, setScrollProgress] = useState(0);
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(mobileViewportQuery).matches);
  const thumbHeightPercent = 35;
  const showsSlider = collections.length > (isMobile ? 4 : 2);

  useEffect(() => {
    const mediaQuery = window.matchMedia(mobileViewportQuery);
    const updateIsMobile = () => setIsMobile(mediaQuery.matches);
    mediaQuery.addEventListener('change', updateIsMobile);
    return () => mediaQuery.removeEventListener('change', updateIsMobile);
  }, []);

  const updateScrollProgress = () => {
    const list = listRef.current;
    if (!list) return;
    const maxScroll = isMobile ? list.scrollWidth - list.clientWidth : list.scrollHeight - list.clientHeight;
    const scrollPosition = isMobile ? list.scrollLeft : list.scrollTop;
    setScrollProgress(maxScroll > 0 ? Math.min((scrollPosition / maxScroll) * (100 - thumbHeightPercent), 100 - thumbHeightPercent) : 0);
  };

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const handleWheel = (event: WheelEvent) => {
      const canScroll = isMobile ? list.scrollWidth > list.clientWidth : list.scrollHeight > list.clientHeight;
      if (!canScroll) return;
      event.preventDefault();
      list.scrollBy(isMobile ? { left: event.deltaY, behavior: 'auto' } : { top: event.deltaY, behavior: 'auto' });
    };
    list.addEventListener('wheel', handleWheel, { passive: false });
    return () => list.removeEventListener('wheel', handleWheel);
  }, [isMobile]);

  const beginSliderDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const list = listRef.current;
    if (!event.isPrimary || !list) return;
    event.preventDefault();
    sliderDrag.current = { pointerId: event.pointerId, startPosition: isMobile ? event.clientX : event.clientY, startScroll: isMobile ? list.scrollLeft : list.scrollTop };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveSliderDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = sliderDrag.current;
    const list = listRef.current;
    const track = trackRef.current;
    const thumb = thumbRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !list || !track || !thumb) return;
    const trackBounds = track.getBoundingClientRect();
    const thumbBounds = thumb.getBoundingClientRect();
    const trackTravel = isMobile ? trackBounds.width - thumbBounds.width : trackBounds.height - thumbBounds.height;
    const maxScroll = isMobile ? list.scrollWidth - list.clientWidth : list.scrollHeight - list.clientHeight;
    const position = isMobile ? event.clientX : event.clientY;
    if (trackTravel > 0 && maxScroll > 0) list.scrollTo(isMobile ? { left: drag.startScroll + ((position - drag.startPosition) / trackTravel) * maxScroll, behavior: 'auto' } : { top: drag.startScroll + ((position - drag.startPosition) / trackTravel) * maxScroll, behavior: 'auto' });
  };
  const endSliderDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (sliderDrag.current?.pointerId !== event.pointerId) return;
    sliderDrag.current = undefined;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return <div className={showsSlider ? 'collection-list-window' : 'collection-list-window no-slider'}><nav ref={listRef} className="collection-list" aria-label="Список колекцій" onScroll={updateScrollProgress}>{collections.map((collection) => <button key={collection.id} className={collection.id === selectedCollectionId ? 'collection-item selected' : 'collection-item'} onClick={() => onSelect(collection.id)}><strong>{collection.name}</strong><small>{collection.global ? 'Сімейна' : collection.canManage ? 'Ваша' : 'Надано доступ'}</small></button>)}</nav>
    {showsSlider && <div className="collection-slider" aria-label="Гортання колекцій" onPointerDown={beginSliderDrag} onPointerMove={moveSliderDrag} onPointerUp={endSliderDrag} onPointerCancel={endSliderDrag}><div className="collection-scroll-track" ref={trackRef}><div className="collection-scroll-thumb" ref={thumbRef} style={isMobile ? { left: `${scrollProgress}%`, width: `${thumbHeightPercent}%` } : { top: `${scrollProgress}%`, height: `${thumbHeightPercent}%` }} /></div></div>}
  </div>;
}

function MobileAlbumSlider({ albums, selectedAlbumId, allSelected, hasMore, loadingMore, loadError, onNearEnd, onRetry, onOpen }: { albums: AlbumSummary[]; selectedAlbumId?: number; allSelected: boolean; hasMore: boolean; loadingMore: boolean; loadError?: string; onNearEnd: () => void; onRetry: () => void; onOpen: (albumId: number) => void }) {
  const gridRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const sliderDrag = useRef<{ pointerId: number; startX: number; startScrollLeft: number }>();
  const prefetchedFirstChunk = useRef(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const thumbWidthPercent = 35;
  const showsSlider = albums.length > 4 || hasMore || loadingMore;

  const updateScrollProgress = () => {
    const grid = gridRef.current;
    if (!grid) return;
    const maxScroll = grid.scrollWidth - grid.clientWidth;
    setScrollProgress(maxScroll > 0 ? Math.min((grid.scrollLeft / maxScroll) * (100 - thumbWidthPercent), 100 - thumbWidthPercent) : 0);
    if (hasMore && !loadingMore && !loadError && maxScroll > 0 && maxScroll - grid.scrollLeft <= grid.clientWidth) onNearEnd();
  };

  useEffect(() => {
    if (prefetchedFirstChunk.current || albums.length === 0 || !hasMore || loadingMore || loadError) return;
    prefetchedFirstChunk.current = true;
    const frame = requestAnimationFrame(onNearEnd);
    return () => cancelAnimationFrame(frame);
  }, [albums.length, hasMore, loadError, loadingMore, onNearEnd]);

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const handleWheel = (event: WheelEvent) => {
      if (grid.scrollWidth <= grid.clientWidth) return;
      event.preventDefault();
      grid.scrollBy({ left: event.deltaY, behavior: 'auto' });
    };
    grid.addEventListener('wheel', handleWheel, { passive: false });
    return () => grid.removeEventListener('wheel', handleWheel);
  }, []);

  const beginSliderDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const grid = gridRef.current;
    if (!event.isPrimary || !grid) return;
    event.preventDefault();
    sliderDrag.current = { pointerId: event.pointerId, startX: event.clientX, startScrollLeft: grid.scrollLeft };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveSliderDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = sliderDrag.current;
    const grid = gridRef.current;
    const track = trackRef.current;
    const thumb = thumbRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !grid || !track || !thumb) return;
    const trackTravel = track.getBoundingClientRect().width - thumb.getBoundingClientRect().width;
    const maxScroll = grid.scrollWidth - grid.clientWidth;
    if (trackTravel > 0 && maxScroll > 0) grid.scrollTo({ left: drag.startScrollLeft + ((event.clientX - drag.startX) / trackTravel) * maxScroll, behavior: 'auto' });
  };
  const endSliderDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (sliderDrag.current?.pointerId !== event.pointerId) return;
    sliderDrag.current = undefined;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return <div className={showsSlider ? 'album-list-window' : 'album-list-window no-slider'}><div className="albums-grid album-list" ref={gridRef} aria-label="Список альбомів" onScroll={updateScrollProgress}>{albums.map((album) => <AlbumCard key={album.id} album={album} selected={album.id === selectedAlbumId} allSelected={allSelected} onOpen={() => onOpen(album.id)} />)}{loadingMore && Array.from({ length: 4 }, (_, index) => <span className="album-loading-placeholder" key={`loading-${index}`} aria-hidden="true" />)}{loadError && <div className="album-feed-retry"><span>{loadError}</span><button type="button" onClick={onRetry}>Повторити</button></div>}</div>
    {showsSlider && <div className="album-slider" aria-label="Гортання альбомів" onPointerDown={beginSliderDrag} onPointerMove={moveSliderDrag} onPointerUp={endSliderDrag} onPointerCancel={endSliderDrag}><div className="album-scroll-track" ref={trackRef}><div className="album-scroll-thumb" ref={thumbRef} style={{ left: `${scrollProgress}%`, width: `${thumbWidthPercent}%` }} /></div></div>}
  </div>;
}

function DeletedMemoriesBucket({ memories, selectedIds, busy, onToggle, onRestore, onRestoreSelected, onDelete, onDeleteSelected }: {
  memories: DeletedMemory[];
  selectedIds: Set<number>;
  busy: boolean;
  onToggle: (memoryId: number) => void;
  onRestore: (memoryId: number) => void;
  onRestoreSelected: () => void;
  onDelete: (memory: DeletedMemory) => void;
  onDeleteSelected: () => void;
}) {
  if (memories.length === 0) {
    return <p className="empty-state deleted-memory-empty">У видалених спогадах поки порожньо.</p>;
  }

  return <div className="deleted-memory-bucket">
    <div className="deleted-memory-toolbar">
      <p><strong>{memories.length}</strong> спогадів очікують остаточного видалення</p>
      <div className="deleted-memory-selection">
        <span aria-live="polite">{selectedIds.size}</span>
        <button type="button" className="secondary" onClick={onRestoreSelected} disabled={busy || selectedIds.size === 0}>
          <RestoreIcon /> Відновити вибрані
        </button>
        <button type="button" className="danger-button" onClick={onDeleteSelected} disabled={busy || selectedIds.size === 0}>
          <DeleteIcon /> Видалити назавжди
        </button>
      </div>
    </div>
    <div className="deleted-memory-grid">
      {memories.map((memory) => {
        const asset = previewAsset(memory);
        return <article className={selectedIds.has(memory.id) ? 'deleted-memory-card selected' : 'deleted-memory-card'} key={memory.id}>
          <button type="button" className="deleted-memory-select" onClick={() => onToggle(memory.id)}
            aria-pressed={selectedIds.has(memory.id)} aria-label={`Вибрати спогад ${memory.title}`}>
            {selectedIds.has(memory.id) ? '✓' : ''}
          </button>
          <div className="deleted-memory-preview">
            {browseUrl(asset)
              ? <img src={browseUrl(asset)} alt="" loading="lazy" decoding="async" />
                : <span aria-hidden="true">✦</span>}
          </div>
          <div className="deleted-memory-details">
            <h3>{memory.title}</h3>
            <p>Видалив(-ла): <strong>{memory.deletedByEmail}</strong></p>
            <p>Переміщено: {formatDate(memory.deletedAt)}</p>
            <p className="deleted-memory-deadline">Назавжди: {formatDate(memory.purgeAt)}</p>
            <button type="button" className="secondary deleted-memory-restore" onClick={() => onRestore(memory.id)} disabled={busy}>
              <RestoreIcon /> Відновити
            </button>
            <button type="button" className="danger-button deleted-memory-permanent" onClick={() => onDelete(memory)} disabled={busy}>
              <DeleteIcon /> Видалити назавжди
            </button>
          </div>
        </article>;
      })}
    </div>
  </div>;
}

type ServiceCard = { id: 'MEMORIES' | 'CALENDAR' | 'CHORES' | 'TRADITIONS'; title: string; description: string; eyebrow: string; };

const serviceCards: ServiceCard[] = [
  { id: 'MEMORIES', eyebrow: 'Вже доступно', title: 'Сімейні спогади', description: 'Фото, відео й історії, до яких хочеться повертатися.' },
  { id: 'CALENDAR', eyebrow: 'Незабаром', title: 'Родинний календар', description: 'Збирайте важливі дні, зустрічі та маленькі плани в одному місці.' },
  { id: 'CHORES', eyebrow: 'Незабаром', title: 'Рейтинг поведінки', description: 'Відзначайте добрі вчинки та підтримуйте маленькі щоденні перемоги.' },
  { id: 'TRADITIONS', eyebrow: 'Незабаром', title: 'Family Status', description: 'Діліться настроєм, новинами й тим, чим живе родина сьогодні.' },
];

function ServiceIllustration({ service }: { service: ServiceCard['id'] }) {
  const serviceAsset = (filename: string) => `${import.meta.env.BASE_URL}services/${filename}`;
  if (service === 'MEMORIES') return <img src={serviceAsset('memories-icon.png')} alt="" />;
  if (service === 'CALENDAR') return <img src={serviceAsset('family-calendar-icon.png')} alt="" />;
  if (service === 'CHORES') return <img src={serviceAsset('behavior-rating-icon.png')} alt="" />;
  return <img src={serviceAsset('family-status-icon.png')} alt="" />;
}

function AppHub({ session, onOpenMemories, onLogout }: { session: Session; onOpenMemories: () => void; onLogout: () => void }) {
  return <main className="service-hub">
    <header className="hub-header"><a className="hub-brand" href="#top" aria-label="Gugum, головна сторінка"><img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" /><span>gugum</span></a><div className="hub-account"><span>{session.email}</span><button type="button" className="hub-logout" onClick={onLogout}>Вийти</button></div></header>
    <section className="hub-intro" id="top"><div><p className="hub-intro-title">Ваш сімейний простір</p></div><div className="hub-sun" aria-hidden="true"><span>✦</span><i /><b /></div></section>
    <section className="services-section" aria-labelledby="services-title"><div className="services-heading"><h2 id="services-title">Оберіть простір</h2><span className="services-note">1 із 4 сервісів готовий</span></div><div className="services-grid">{serviceCards.map((service) => {
      const available = service.id === 'MEMORIES';
      return <article className={`service-card service-${service.id.toLowerCase()}${available ? ' is-available' : ''}`} key={service.id}><div className="service-card-top"><span className="service-status">{service.eyebrow}</span><div className="service-illustration"><ServiceIllustration service={service.id} /></div></div><div className="service-copy"><h3>{service.title}</h3><p>{service.description}</p></div>{available ? <button type="button" className="open-service" onClick={onOpenMemories}>Відкрити спогади <span aria-hidden="true">→</span></button> : <span className="service-waiting">Ми вже готуємо цей простір</span>}</article>;
    })}</div></section>
    <footer className="hub-footer"><span>Gugum · місце для своїх</span><span>Зроблено з теплом для родини</span></footer>
  </main>;
}

function Admin({ session, platform, onBackToHub, onLogout, onUnauthorized }: { session: Session; platform: boolean; onBackToHub: () => void; onLogout: () => void; onUnauthorized: () => void }) {
  const [users, setUsers] = useState<User[]>([]);
  const [email, setEmail] = useState('');
  const [temporaryPassword, setTemporaryPassword] = useState<{ email: string; value: string }>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleError = useCallback((reason: unknown, fallback: string) => {
    if (reason instanceof ApiError && reason.sessionInvalid) {
      onUnauthorized();
      return;
    }
    setError(reason instanceof Error ? reason.message : fallback);
  }, [onUnauthorized]);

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

  useEffect(() => { void loadUsers(); }, [loadUsers]);

  async function createMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true); setError(undefined); setCopied(false); setTemporaryPassword(undefined);
    try {
      const created = await api.createMember(session.accessToken, email);
      setEmail('');
      if (created.temporaryPassword) setTemporaryPassword({ email: created.email, value: created.temporaryPassword });
      setUsers((current) => [...current, { id: created.id, email: created.email, role: created.role }].sort((left, right) => left.email.localeCompare(right.email)));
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

  return <main className="admin-space">
    <header className="admin-header"><div><p className="eyebrow">Лише для власника</p><h1>Адміністрування</h1></div><div className="admin-header-actions"><button type="button" className="secondary" onClick={onBackToHub}>До головної</button><button type="button" className="hub-logout" onClick={onLogout}>Вийти</button></div></header>
    <section className="admin-grid">
      <section className="admin-card" aria-labelledby="new-member-title"><p className="eyebrow">Новий обліковий запис</p><h2 id="new-member-title">Додати користувача</h2>{platform ? <p className="muted">Облікові записи та доступ до Gugum налаштовує адміністратор платформи.</p> : <><p className="muted">Gugum створить надійний тимчасовий пароль. Покажемо його лише один раз.</p><form onSubmit={createMember} className="form-stack"><label>Електронна пошта<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="user@example.com" required maxLength={320} autoFocus /></label><button type="submit" disabled={saving}>{saving ? 'Створюємо…' : 'Створити користувача'}</button></form></>}{error && <p className="form-error" role="alert">{error}</p>}
        {temporaryPassword && <div className="temporary-password" role="status"><p className="eyebrow">Передайте користувачу</p><strong>{temporaryPassword.email}</strong><code>{temporaryPassword.value}</code><p>Збережіть цей пароль зараз — повторно його не буде показано.</p><button type="button" className="secondary" onClick={() => void copyTemporaryPassword()}>{copied ? 'Скопійовано' : 'Скопіювати пароль'}</button></div>}
      </section>
      <section className="admin-card" aria-labelledby="users-title"><div className="admin-users-heading"><div><p className="eyebrow">{platform ? 'Користувачі, які вже входили' : 'Поточні облікові записи'}</p><h2 id="users-title">Користувачі</h2></div><button type="button" className="secondary" onClick={() => void loadUsers()} disabled={loading}>Оновити</button></div>{loading ? <p className="muted">Завантажуємо…</p> : <ul className="admin-user-list">{users.map((user) => <li key={user.id}><span>{user.email}</span>{!platform && <small>{user.role === 'OWNER' ? 'Власник' : 'Учасник'}</small>}</li>)}</ul>}</section>
    </section>
  </main>;
}

function Workspace({ session, platform, initialNavigation, onLogout, onUnauthorized, onBackToHub, onNavigationChange }: { session: Session; platform: boolean; initialNavigation?: SavedNavigation; onLogout: () => void; onUnauthorized: () => void; onBackToHub: () => void; onNavigationChange: (navigation: SavedNavigation) => void }) {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [selectedCollectionId, setSelectedCollectionId] = useState<number | undefined>(initialNavigation?.collectionId);
  const [, setMemories] = useState<Memory[]>([]);
  const [latestMemories, setLatestMemories] = useState<Memory[]>([]);
  const [previewItems, setPreviewItems] = useState<MemoryPreviewItem[]>([]);
  const [, setPreviewCursor] = useState<string | null>();
  const [previewHasMore, setPreviewHasMore] = useState(false);
  const [previewTotalItems, setPreviewTotalItems] = useState(0);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewLoadError, setPreviewLoadError] = useState<string>();
  const previewCursorRef = useRef<string | null>();
  const previewHasMoreRef = useRef(false);
  const previewRequestActive = useRef(false);
  const previewStatusRefreshActive = useRef(false);
  const previewContext = useRef('');
  const previewRequest = useRef<FeedContext>();
  const previewRequestController = useRef<AbortController>();
  const feedCache = useRef(new Map<string, CachedFeed>());
  const [feedStale, setFeedStale] = useState(false);
  const [deletedMemories, setDeletedMemories] = useState<DeletedMemory[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [albumSummaryPage, setAlbumSummaryPage] = useState<AlbumSummaryPage>({ items: [], page: 0, size: desktopAlbumsPerPage, totalItems: 0, hasMore: false });
  const [mobileAlbumItems, setMobileAlbumItems] = useState<AlbumSummary[]>([]);
  const [mobileAlbumHasMore, setMobileAlbumHasMore] = useState(false);
  const [loadingMobileAlbums, setLoadingMobileAlbums] = useState(false);
  const [mobileAlbumLoadError, setMobileAlbumLoadError] = useState<string>();
  const mobileAlbumNextPage = useRef(0);
  const mobileAlbumHasMoreRef = useRef(false);
  const mobileAlbumRequestActive = useRef(false);
  const mobileAlbumRequestController = useRef<AbortController>();
  const mobileAlbumCollection = useRef<number>();
  const desktopAlbumSummaryCache = useRef(new Map<string, AlbumSummaryPage>());
  const desktopAlbumSummaryRequests = useRef(new Map<string, Promise<AlbumSummaryPage>>());
  const albumSummaryRequestController = useRef<AbortController>();
  const [albumSummariesStale, setAlbumSummariesStale] = useState(false);
  const [selectedAlbumId, setSelectedAlbumId] = useState<number | undefined>(initialNavigation?.albumId);
  const [albumPage, setAlbumPage] = useState(initialNavigation?.albumPage ?? 0);
  const [memoryView, setMemoryView] = useState<MemoryView>(initialNavigation?.memoryView ?? 'LATEST');
  const [mediaTypeFilter, setMediaTypeFilter] = useState<MediaTypeFilter>(initialNavigation?.mediaTypeFilter ?? 'ALL');
  const [activeDialog, setActiveDialog] = useState<ActiveDialog>();
  const [memoryToView, setMemoryToView] = useState<{ memory: Memory; assetId?: string }>();
  const [viewerAlbumMemoryIds, setViewerAlbumMemoryIds] = useState<number[]>();
  const focusedMemoryRequest = useRef<AbortController>();
  const focusedMemoryPrefetchRequest = useRef<AbortController>();
  const focusedMemoryPrefetchImage = useRef<HTMLImageElement>();
  const focusedPreviewPreloads = useRef<HTMLImageElement[]>([]);
  const prefetchedFocusedMemories = useRef(new Map<string, Memory>());
  const viewerAlbumMemoryIdsCache = useRef(new Map<string, number[]>());
  const viewerAlbumMemoryIdsRequest = useRef<AbortController>();
  const refreshedFocusedAssets = useRef(new Set<string>());
  const [memoryToDelete, setMemoryToDelete] = useState<Memory>();
  const [deletedMemoryToDelete, setDeletedMemoryToDelete] = useState<DeletedMemory>();
  const [albumMembershipChange, setAlbumMembershipChange] = useState<{ memory: Memory; target: Album; mode: 'FROM_NO_ALBUM' | 'TO_NO_ALBUM' | 'CHOICE' | 'ALREADY_THERE' }>();
  const [bulkAlbumTargetId, setBulkAlbumTargetId] = useState(0);
  const [bulkAlbumOperation, setBulkAlbumOperation] = useState<'ADD' | 'MOVE'>('ADD');
  const draggedMemoryRef = useRef<Memory>();
  const [dragPreview, setDragPreview] = useState<{ memory: Memory; x: number; y: number }>();
  const [selectedMemoryIds, setSelectedMemoryIds] = useState<Set<number>>(new Set());
  const [selectedDeletedMemoryIds, setSelectedDeletedMemoryIds] = useState<Set<number>>(new Set());
  const [accessGrantToDelete, setAccessGrantToDelete] = useState<Collection['accessList'][number]>();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingDeleted, setLoadingDeleted] = useState(false);
  const [error, setError] = useState<string>();
  const [title, setTitle] = useState(''); const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]); const fileInput = useRef<HTMLInputElement>(null);
  const [memoryAlbumChoice, setMemoryAlbumChoice] = useState<number | 'NEW'>(0);
  const [newAlbumName, setNewAlbumName] = useState('');
  const [standaloneAlbumName, setStandaloneAlbumName] = useState('');
  const isMobile = useIsMobile();
  const albumsPerPage = desktopAlbumsPerPage;
  const [saving, setSaving] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState(''); const [newCollectionDescription, setNewCollectionDescription] = useState('');
  const [accessEmail, setAccessEmail] = useState(''); const [accessPermission, setAccessPermission] = useState<'VIEW' | 'CONTRIBUTE'>('VIEW');
  const [accessSubject, setAccessSubject] = useState('');
  const [eligibleUsers, setEligibleUsers] = useState<EligibleUser[]>([]);
  const [directoryError, setDirectoryError] = useState(false);
  const [role, setRole] = useState<'OWNER' | 'MEMBER'>('MEMBER');
  const [rolePermission, setRolePermission] = useState<'VIEW' | 'CONTRIBUTE'>('VIEW');
  const preserveRestoredNavigation = useRef(Boolean(initialNavigation?.collectionId));

  const selected = collections.find((collection) => collection.id === selectedCollectionId);
  useEffect(() => {
    if (!platform || activeDialog !== 'ACCESS' || !selectedCollectionId) return;
    let current = true;
    setEligibleUsers([]); setAccessSubject(''); setDirectoryError(false);
    void api.listEligibleUsers(session.accessToken, selectedCollectionId)
      .then((result) => { if (current) setEligibleUsers(result); })
      .catch(() => { if (current) setDirectoryError(true); });
    return () => { current = false; };
  }, [platform, activeDialog, selectedCollectionId, session.accessToken]);
  const selectedAlbumName = albumSummaryPage.items.find((album) => album.id === selectedAlbumId)?.name
    ?? albums.find((album) => album.id === selectedAlbumId)?.name;
  const albumPageCount = Math.max(1, Math.ceil(albumSummaryPage.totalItems / albumsPerPage));
  const visibleAlbums = albumSummaryPage.items;
  const allAlbumsSelected = selectedAlbumId === undefined;
  const allMemories = Array.from(new Map(previewItems.map((item) => [item.memory.id, item.memory])).values());
  const currentMemoryViewCount = memoryView === 'LATEST' ? latestMemories.length : previewTotalItems;
  const allMemoryGridItems: { memory: Memory; asset?: Asset }[] = previewItems.map((item) => ({
    memory: item.memory, asset: item.assetId ? item.memory.assets.find((asset) => asset.id === item.assetId) : undefined,
  }));
  const selectedDownloadCount = new Set(previewItems
    .filter((item) => selectedMemoryIds.has(item.memory.id) && item.memory.assets.some((asset) => asset.status === 'READY'))
    .map((item) => item.memory.id)).size;
  const normalizedAccessEmail = accessEmail.trim().toLowerCase();
  const selectedAccessUser = users.find((user) => !platform && user.email.toLowerCase() === normalizedAccessEmail);
  const directAccess = selected?.accessList.find((grant) => platform ? !!accessSubject && grant.userSubject === accessSubject : grant.userEmail?.toLowerCase() === normalizedAccessEmail);
  const roleAccessCoveringUser = !platform && selectedAccessUser && selected?.accessList.find((grant) => grant.role === selectedAccessUser.role && permissionCovers(grant.permission, accessPermission));
  const userAccessBlockReason = !(platform ? accessSubject : normalizedAccessEmail) ? undefined
    : selected?.global ? 'Усі авторизовані користувачі вже мають перегляд і додавання у сімейній колекції.'
      : directAccess ? 'Для цього користувача вже є окремий запис доступу.'
        : !platform && selectedAccessUser && selected?.createdByEmail.toLowerCase() === normalizedAccessEmail ? 'Власник колекції вже має повний доступ.'
          : roleAccessCoveringUser ? `Доступ цього користувача вже покриває роль «${selectedAccessUser?.role === 'OWNER' ? 'Власник' : 'Учасник'}».`
            : undefined;
  const existingRoleAccess = selected?.accessList.find((grant) => grant.role === role);
  const roleAccessBlockReason = selected?.global ? 'Усі авторизовані користувачі вже мають доступ до сімейної колекції.'
    : existingRoleAccess ? 'Для цієї ролі вже налаштовано доступ.' : undefined;
  const closeDialog = () => { setActiveDialog(undefined); setMemoryToDelete(undefined); setDeletedMemoryToDelete(undefined); setAlbumMembershipChange(undefined); setAccessGrantToDelete(undefined); setError(undefined); };
  const cancelFocusedPrefetches = () => {
    focusedMemoryPrefetchRequest.current?.abort();
    focusedMemoryPrefetchRequest.current = undefined;
    if (focusedMemoryPrefetchImage.current) focusedMemoryPrefetchImage.current.src = '';
    focusedMemoryPrefetchImage.current = undefined;
    focusedPreviewPreloads.current.forEach((image) => { image.src = ''; });
    focusedPreviewPreloads.current = [];
  };
  useEffect(() => {
    viewerAlbumMemoryIdsRequest.current?.abort();
    if (!memoryToView || !selected) {
      setViewerAlbumMemoryIds(undefined);
      return;
    }
    const key = `${selected.id}:${selectedAlbumId ?? 'all'}`;
    const cached = viewerAlbumMemoryIdsCache.current.get(key);
    if (cached) {
      setViewerAlbumMemoryIds(cached);
      return;
    }
    setViewerAlbumMemoryIds(undefined);
    const request = new AbortController();
    viewerAlbumMemoryIdsRequest.current = request;
    void api.listAlbumMemorySelection(session.accessToken, selected.id, selectedAlbumId, request.signal)
      .then((memoryIds) => {
        if (request.signal.aborted) return;
        viewerAlbumMemoryIdsCache.current.set(key, memoryIds);
        setViewerAlbumMemoryIds(memoryIds);
      })
      .catch((reason: unknown) => {
        if (reason instanceof ApiError && reason.sessionInvalid) onUnauthorized();
      })
      .finally(() => { if (viewerAlbumMemoryIdsRequest.current === request) viewerAlbumMemoryIdsRequest.current = undefined; });
    return () => request.abort();
  }, [memoryToView?.memory.id, selected?.id, selectedAlbumId, session.accessToken]);
  useEffect(() => () => { focusedMemoryRequest.current?.abort(); cancelFocusedPrefetches(); prefetchedFocusedMemories.current.clear(); }, [selected?.id, selectedAlbumId, mediaTypeFilter]);
  const openMemoryViewer = (memory: Memory, asset?: Asset) => {
    if (!selected) return;
    focusedMemoryRequest.current?.abort();
    const cacheKey = asset ? `${memory.id}:${asset.id}` : undefined;
    const prefetched = cacheKey ? prefetchedFocusedMemories.current.get(cacheKey) : undefined;
    if (prefetched?.assets.some((candidate) => candidate.id === asset?.id && candidate.viewUrl && previewUrlIsStillValid(candidate.viewUrlExpiresAt))) {
      cancelFocusedPrefetches();
      setMemoryToView({ memory: mergeFocusedMemoryDetail(memory, prefetched), assetId: asset?.id });
      return;
    }
    cancelFocusedPrefetches();
    const request = new AbortController();
    focusedMemoryRequest.current = request;
    void api.getMemory(session.accessToken, selected.id, memory.id, asset?.id, request.signal)
      .then((detail) => {
        if (request.signal.aborted) return;
        setMemoryToView({
          memory: mergeFocusedMemoryDetail(memory, detail),
          assetId: asset?.id,
        });
      })
      .catch((reason: unknown) => {
        if (request.signal.aborted || (reason instanceof DOMException && reason.name === 'AbortError')) return;
        if (reason instanceof ApiError && reason.sessionInvalid) onUnauthorized();
        else setError(reason instanceof Error ? reason.message : 'Не вдалося відкрити спогад. Спробуйте ще раз.');
      }).finally(() => { if (focusedMemoryRequest.current === request) focusedMemoryRequest.current = undefined; });
  };
  const prefetchFocusedNeighbors = (memory: Memory, memories: Memory[]) => {
    const currentIndex = memories.findIndex((candidate) => candidate.id === memory.id);
    if (currentIndex < 0) return;
    cancelFocusedPrefetches();
    prefetchedFocusedMemories.current.clear();
    const upcoming = memories.slice(currentIndex + 1, currentIndex + 3);
    focusedPreviewPreloads.current = upcoming.map((candidate) => browseUrl(previewAsset(candidate)))
      .filter((url): url is string => Boolean(url)).map((url) => {
        const image = new Image();
        image.decoding = 'async';
        image.setAttribute('fetchpriority', 'low');
        image.src = url;
        return image;
      });
    if (!selected || !permitsOriginalMediaPrefetch()) return;
    const nextImage = upcoming.map((candidate) => ({ memory: candidate, asset: previewAsset(candidate) }))
      .find((candidate): candidate is { memory: Memory; asset: Asset } => Boolean(candidate.asset?.contentType.startsWith('image/')));
    if (!nextImage) return;
    const request = new AbortController();
    focusedMemoryPrefetchRequest.current = request;
    void api.getMemory(session.accessToken, selected.id, nextImage.memory.id, nextImage.asset.id, request.signal)
      .then((detail) => {
        if (request.signal.aborted) return;
        const prefetchedAsset = detail.assets.find((candidate) => candidate.id === nextImage.asset.id);
        if (!prefetchedAsset?.viewUrl) return;
        prefetchedFocusedMemories.current.set(`${nextImage.memory.id}:${nextImage.asset.id}`, detail);
        const image = new Image();
        image.decoding = 'async';
        image.setAttribute('fetchpriority', 'low');
        image.src = prefetchedAsset.viewUrl;
        focusedMemoryPrefetchImage.current = image;
      })
      .catch((reason: unknown) => { if (reason instanceof ApiError && reason.sessionInvalid) onUnauthorized(); })
      .finally(() => { if (focusedMemoryPrefetchRequest.current === request) focusedMemoryPrefetchRequest.current = undefined; });
  };
  const refreshFocusedAsset = (memory: Memory, asset: Asset) => {
    const key = `${memory.id}:${asset.id}`;
    if (refreshedFocusedAssets.current.has(key)) return;
    refreshedFocusedAssets.current.add(key);
    openMemoryViewer(memory, asset);
  };
  const selectAlbum = (albumId: number) => { setSelectedAlbumId(albumId); setMemoryView('ALL'); };
  const showAllMemories = () => { setSelectedAlbumId(undefined); setMemoryView('ALL'); };
  const handleRequestError = useCallback((reason: unknown, fallback: string) => {
    if (reason instanceof ApiError && reason.sessionInvalid) {
      onUnauthorized();
      return;
    }
    if (reason instanceof ApiError && reason.status === 403) {
      previewRequestController.current?.abort();
      albumSummaryRequestController.current?.abort();
      mobileAlbumRequestController.current?.abort();
      feedCache.current.clear();
      desktopAlbumSummaryCache.current.clear();
      desktopAlbumSummaryRequests.current.clear();
      setLatestMemories([]);
      setPreviewItems([]);
      setAlbumSummaryPage({ items: [], page: 0, size: desktopAlbumsPerPage, totalItems: 0, hasMore: false });
      setMobileAlbumItems([]);
    }
    setError(reason instanceof Error ? reason.message : fallback);
  }, [onUnauthorized]);
  const loadCollections = useCallback(async () => {
    const next = await api.listCollections(session.accessToken);
    setCollections(next);
    setSelectedCollectionId((current) => next.some((collection) => collection.id === current) ? current : next[0]?.id);
  }, [session.accessToken]);
  const feedCacheKey = useCallback((request: FeedContext) => `${session.email}:${request.collectionId}:${request.albumId ?? 'all'}:${request.mediaType}`, [session.email]);
  const applyCachedFeed = useCallback((cached: CachedFeed) => {
    const chunks = cached.loadedCursors.map((cursor) => cached.chunks.get(cursor)).filter((chunk): chunk is MemoryPreviewChunk => Boolean(chunk));
    const last = chunks[chunks.length - 1];
    if (cached.latest) setLatestMemories(cached.latest);
    setPreviewItems(chunks.flatMap((chunk) => chunk.items));
    previewCursorRef.current = last?.nextCursor;
    setPreviewCursor(last?.nextCursor);
    previewHasMoreRef.current = Boolean(last?.hasMore);
    setPreviewHasMore(Boolean(last?.hasMore));
    setPreviewTotalItems(chunks[0]?.totalItems ?? 0);
  }, []);
  const loadMemoryFeeds = useCallback(async (collectionId: number, reset = true, preserveError = false) => {
    const request = previewRequest.current ?? { collectionId, albumId: selectedAlbumId, mediaType: mediaTypeFilter };
    const context = feedCacheKey(request);
    const cursor = reset ? '' : previewCursorRef.current;
    if (!reset && (!previewHasMoreRef.current || !cursor)) return;
    if (!reset && previewRequestActive.current) return;
    const cached = feedCache.current.get(context) ?? { chunks: new Map<string, MemoryPreviewChunk>(), loadedCursors: [] };
    feedCache.current.set(context, cached);
    if (reset) {
      previewRequestController.current?.abort();
      previewRequestController.current = new AbortController();
      if (cached.chunks.size) {
        applyCachedFeed(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
    }
    const controller = previewRequestController.current ?? new AbortController();
    previewRequestController.current = controller;
    previewRequestActive.current = true;
    setLoadingPreview(true);
    setPreviewLoadError(undefined);
    try {
      const [latest, preview] = await Promise.all([
        reset ? api.listLatestMemories(session.accessToken, collectionId, request.albumId, controller.signal) : Promise.resolve<Memory[] | undefined>(undefined),
        api.listMemoryPreviews(session.accessToken, collectionId, {
          albumId: request.albumId, mediaType: request.mediaType, cursor: cursor || undefined, size: 36,
        }, controller.signal),
      ]);
      if (controller.signal.aborted || previewContext.current !== context) return;
      if (latest) cached.latest = retainLatestPreviewUrls(cached.latest, latest);
      cached.chunks.set(cursor ?? '', retainChunkPreviewUrls(cached.chunks.get(cursor ?? ''), preview));
      if (!cached.loadedCursors.includes(cursor ?? '')) cached.loadedCursors.push(cursor ?? '');
      if (reset && cached.loadedCursors.length > 1) {
        const refreshedChunks = await Promise.all(cached.loadedCursors.filter((loadedCursor) => loadedCursor !== '').map(async (loadedCursor) => ({
          cursor: loadedCursor,
          chunk: await api.listMemoryPreviews(session.accessToken, collectionId, {
            albumId: request.albumId, mediaType: request.mediaType, cursor: loadedCursor, size: 36,
          }, controller.signal),
        })));
        if (controller.signal.aborted || previewContext.current !== context) return;
        refreshedChunks.forEach(({ cursor: refreshedCursor, chunk }) => cached.chunks.set(refreshedCursor, retainChunkPreviewUrls(cached.chunks.get(refreshedCursor), chunk)));
      }
      applyCachedFeed(cached);
      setFeedStale(false);
      if (!preserveError) setError(undefined);
      return preview;
    } catch (reason) {
      if (controller.signal.aborted || (reason instanceof DOMException && reason.name === 'AbortError')) return;
      if (reason instanceof ApiError && reason.status === 403) feedCache.current.clear();
      setFeedStale(true);
      if (reset && cached.chunks.size === 0) handleRequestError(reason, 'Не вдалося завантажити спогади.');
      else setPreviewLoadError('Показуємо збережені спогади. Не вдалося оновити дані.');
    } finally {
      if (previewRequestController.current === controller) {
        previewRequestController.current = undefined;
        previewRequestActive.current = false;
        setLoadingPreview(false);
        if (reset) setLoading(false);
      }
    }
  }, [applyCachedFeed, feedCacheKey, handleRequestError, mediaTypeFilter, selectedAlbumId, session.accessToken]);
  const loadMemories = useCallback(async (collectionId: number, preserveError = false) => {
    previewRequestController.current?.abort();
    const request = { collectionId, albumId: selectedAlbumId, mediaType: mediaTypeFilter };
    previewContext.current = feedCacheKey(request);
    previewRequest.current = request;
    await loadMemoryFeeds(collectionId, true, preserveError);
  }, [feedCacheKey, loadMemoryFeeds, mediaTypeFilter, selectedAlbumId]);
  const loadNextPreviewChunk = useCallback(async () => {
    if (!selectedCollectionId) return undefined;
    return loadMemoryFeeds(selectedCollectionId, false, true);
  }, [loadMemoryFeeds, selectedCollectionId]);
  const openNextViewerMemory = useCallback(async (currentMemory: Memory) => {
    let nextChunk = await loadNextPreviewChunk();
    while (nextChunk) {
      const nextMemory = nextChunk.items.map((item) => item.memory).find((memory) => memory.id !== currentMemory.id);
      if (nextMemory) {
        openMemoryViewer(nextMemory, previewAsset(nextMemory));
        return;
      }
      if (!nextChunk.hasMore) return;
      nextChunk = await loadNextPreviewChunk();
    }
  }, [loadNextPreviewChunk]);
  const replaceMemoryInFeeds = useCallback((updated: Memory) => {
    feedCache.current.forEach((cached) => {
      if (cached.latest) cached.latest = cached.latest.map((memory) => memory.id === updated.id ? retainPreviewUrl(memory, updated) : memory);
      cached.chunks.forEach((chunk, cursor) => cached.chunks.set(cursor, {
        ...chunk,
        items: chunk.items.map((item) => item.memory.id === updated.id
          ? { ...item, memory: retainPreviewUrl(item.memory, updated) } : item),
      }));
    });
    setMemories((current) => current.map((memory) => memory.id === updated.id ? updated : memory));
    setLatestMemories((current) => current.map((memory) => memory.id === updated.id ? retainPreviewUrl(memory, updated) : memory));
    setPreviewItems((current) => current.map((item) => item.memory.id === updated.id
      ? { ...item, memory: retainPreviewUrl(item.memory, updated) } : item));
    setMemoryToView((current) => current?.memory.id === updated.id ? { ...current, memory: updated } : current);
  }, []);
  const removeMemoryFromFeeds = useCallback((memoryId: number) => {
    feedCache.current.forEach((cached) => {
      if (cached.latest) cached.latest = cached.latest.filter((memory) => memory.id !== memoryId);
      cached.chunks.forEach((chunk, cursor) => {
        const items = chunk.items.filter((item) => item.memory.id !== memoryId);
        cached.chunks.set(cursor, { ...chunk, items, totalItems: Math.max(0, chunk.totalItems - (chunk.items.length - items.length)) });
      });
    });
    setMemories((current) => current.filter((memory) => memory.id !== memoryId));
    setLatestMemories((current) => current.filter((memory) => memory.id !== memoryId));
    setPreviewItems((current) => current.filter((item) => item.memory.id !== memoryId));
  }, []);
  const adjustAlbumCounts = useCallback((changes: Map<number, number>) => {
    const updatePage = (page: AlbumSummaryPage): AlbumSummaryPage => ({ ...page, items: page.items.map((album) => ({
      ...album,
      activeMemoryCount: Math.max(0, album.activeMemoryCount + (changes.get(album.id) ?? 0)),
    })) });
    desktopAlbumSummaryCache.current.forEach((page, key) => desktopAlbumSummaryCache.current.set(key, updatePage(page)));
    setAlbumSummaryPage(updatePage);
    setMobileAlbumItems((current) => current.map((album) => ({ ...album, activeMemoryCount: Math.max(0, album.activeMemoryCount + (changes.get(album.id) ?? 0)) })));
  }, []);
  const loadDeletedMemories = useCallback(async (collectionId: number, preserveError = false) => {
    setLoadingDeleted(true);
    try {
      setDeletedMemories(await api.listDeletedMemories(session.accessToken, collectionId));
      if (!preserveError) setError(undefined);
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося завантажити видалені спогади.');
    } finally {
      setLoadingDeleted(false);
    }
  }, [handleRequestError, session.accessToken]);
  const loadAlbums = useCallback(async (collectionId: number) => { setAlbums(await api.listAlbums(session.accessToken, collectionId)); }, [session.accessToken]);
  const loadMobileAlbumChunk = useCallback(async (collectionId: number, reset = false) => {
    if (mobileAlbumRequestActive.current || (!reset && !mobileAlbumHasMoreRef.current)) return;
    const page = reset ? 0 : mobileAlbumNextPage.current;
    const key = `${session.email}:${collectionId}:${page}`;
    const cached = desktopAlbumSummaryCache.current.get(key);
    if (cached) {
      setMobileAlbumItems((current) => reset ? cached.items : [...current, ...cached.items]);
      mobileAlbumNextPage.current = page + 1;
      mobileAlbumHasMoreRef.current = cached.hasMore;
      setMobileAlbumHasMore(cached.hasMore);
      if (reset) setAlbumSummaryPage(cached);
    }
    if (reset) mobileAlbumRequestController.current?.abort();
    const controller = new AbortController();
    mobileAlbumRequestController.current = controller;
    mobileAlbumRequestActive.current = true;
    setLoadingMobileAlbums(true);
    setMobileAlbumLoadError(undefined);
    try {
      const next = await api.listAlbumSummaries(session.accessToken, collectionId, page, controller.signal);
      if (controller.signal.aborted || mobileAlbumCollection.current !== collectionId) return;
      const merged = retainAlbumPreviewUrls(desktopAlbumSummaryCache.current.get(key), next);
      desktopAlbumSummaryCache.current.set(key, merged);
      setMobileAlbumItems((current) => reset ? merged.items : [...current, ...merged.items]);
      mobileAlbumNextPage.current = page + 1;
      mobileAlbumHasMoreRef.current = merged.hasMore;
      setMobileAlbumHasMore(merged.hasMore);
      if (reset) setAlbumSummaryPage(merged);
    } catch (reason) {
      if (controller.signal.aborted || (reason instanceof DOMException && reason.name === 'AbortError')) return;
      if (reason instanceof ApiError && reason.status === 403) desktopAlbumSummaryCache.current.clear();
      setAlbumSummariesStale(true);
      if (!cached) handleRequestError(reason, 'Не вдалося завантажити наступні альбоми.');
      setMobileAlbumLoadError(reason instanceof Error ? reason.message : 'Не вдалося завантажити наступні альбоми.');
    } finally {
      mobileAlbumRequestActive.current = false;
      setLoadingMobileAlbums(false);
    }
  }, [handleRequestError, session.accessToken, session.email]);
  const fetchDesktopAlbumPage = useCallback((collectionId: number, page: number, forceRefresh = false, signal?: AbortSignal) => {
    const key = `${session.email}:${collectionId}:${page}`;
    const cached = desktopAlbumSummaryCache.current.get(key);
    if (cached && !forceRefresh) return Promise.resolve(cached);
    const pending = desktopAlbumSummaryRequests.current.get(key);
    if (pending) return pending;
    const request = api.listAlbumSummaries(session.accessToken, collectionId, page, signal)
      .then((result) => {
        const merged = retainAlbumPreviewUrls(desktopAlbumSummaryCache.current.get(key), result);
        desktopAlbumSummaryCache.current.set(key, merged);
        return merged;
      })
      .finally(() => desktopAlbumSummaryRequests.current.delete(key));
    desktopAlbumSummaryRequests.current.set(key, request);
    return request;
  }, [session.accessToken]);
  const loadAlbumSummaries = useCallback(async (collectionId: number, page: number, preserveError = false) => {
    if (isMobile) {
      mobileAlbumCollection.current = collectionId;
      mobileAlbumNextPage.current = 0;
      mobileAlbumHasMoreRef.current = false;
      setMobileAlbumItems([]);
      setMobileAlbumHasMore(false);
      await loadMobileAlbumChunk(collectionId, true);
      return;
    }
    try {
      albumSummaryRequestController.current?.abort();
      const controller = new AbortController();
      albumSummaryRequestController.current = controller;
      const next = await fetchDesktopAlbumPage(collectionId, page, preserveError, controller.signal);
      if (controller.signal.aborted || selectedCollectionId !== collectionId) return;
      setAlbumSummaryPage(next);
      setAlbumSummariesStale(false);
      if (!preserveError) setError(undefined);
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === 'AbortError') return;
      if (reason instanceof ApiError && reason.status === 403) desktopAlbumSummaryCache.current.clear();
      setAlbumSummariesStale(true);
      if (albumSummaryPage.items.length === 0) handleRequestError(reason, 'Не вдалося завантажити альбоми.');
    }
  }, [albumSummaryPage.items.length, fetchDesktopAlbumPage, handleRequestError, isMobile, loadMobileAlbumChunk, selectedCollectionId]);
  const revalidateVisibleData = useCallback((collectionId: number) => {
    void Promise.all([
      loadMemories(collectionId, true),
      loadAlbumSummaries(collectionId, albumPage, true),
    ]);
  }, [albumPage, loadAlbumSummaries, loadMemories]);

  useEffect(() => { void (async () => { try { await Promise.all([loadCollections(), api.listUsers(session.accessToken).then(setUsers)]); } catch (reason) { handleRequestError(reason, 'Не вдалося завантажити колекції.'); setLoading(false); } })(); }, [handleRequestError, loadCollections, session.accessToken]);
  useEffect(() => {
    previewRequestController.current?.abort();
    albumSummaryRequestController.current?.abort();
    mobileAlbumRequestController.current?.abort();
    const preserveNavigation = preserveRestoredNavigation.current;
    preserveRestoredNavigation.current = false;
    if (!preserveNavigation) {
      setSelectedAlbumId(undefined);
      setAlbumPage(0);
      setMemoryView('LATEST');
    }
    setSelectedMemoryIds(new Set());
    setSelectedDeletedMemoryIds(new Set());
    setMemories([]);
    setLatestMemories([]);
    setPreviewItems([]);
    previewCursorRef.current = undefined;
    setPreviewCursor(undefined);
    previewHasMoreRef.current = false;
    setPreviewHasMore(false);
    setPreviewTotalItems(0);
    setPreviewLoadError(undefined);
    setDeletedMemories([]);
    setAlbums([]);
    setAlbumSummaryPage({ items: [], page: 0, size: albumsPerPage, totalItems: 0, hasMore: false });
    mobileAlbumCollection.current = selectedCollectionId;
    mobileAlbumNextPage.current = 0;
    mobileAlbumHasMoreRef.current = false;
    setMobileAlbumItems([]);
    setMobileAlbumHasMore(false);
    setLoadingMobileAlbums(false);
    setMobileAlbumLoadError(undefined);
  }, [selectedCollectionId]);
  useEffect(() => () => {
    previewRequestController.current?.abort();
    albumSummaryRequestController.current?.abort();
    mobileAlbumRequestController.current?.abort();
    feedCache.current.clear();
    desktopAlbumSummaryCache.current.clear();
    desktopAlbumSummaryRequests.current.clear();
  }, []);
  useEffect(() => {
    onNavigationChange({
      email: session.email,
      area: 'MEMORIES',
      collectionId: selectedCollectionId,
      albumId: selectedAlbumId,
      memoryView,
      mediaTypeFilter,
      albumPage,
    });
  }, [albumPage, mediaTypeFilter, memoryView, onNavigationChange, selectedAlbumId, selectedCollectionId, session.email]);
  useEffect(() => { setAlbumPage((current) => Math.min(current, albumPageCount - 1)); }, [albumPageCount]);
  useEffect(() => { if (selectedCollectionId) void loadMemories(selectedCollectionId); }, [loadMemories, selectedCollectionId]);
  const hasPendingPreviews = [...latestMemories, ...previewItems.map((item) => item.memory)]
    .some((memory) => memory.assets.some((asset) => asset.status === 'READY'
      && (asset.previewStatus === 'PENDING' || asset.previewStatus === 'PROCESSING')));
  useEffect(() => {
    if (!selectedCollectionId || !hasPendingPreviews) return;
    const refresh = window.setInterval(() => {
      if (previewStatusRefreshActive.current) return;
      previewStatusRefreshActive.current = true;
      void loadMemories(selectedCollectionId, true).finally(() => { previewStatusRefreshActive.current = false; });
    }, 4_000);
    return () => window.clearInterval(refresh);
  }, [hasPendingPreviews, loadMemories, selectedCollectionId]);
  useEffect(() => { if (selectedCollectionId && !isMobile) void loadAlbumSummaries(selectedCollectionId, albumPage); }, [albumPage, isMobile, loadAlbumSummaries, selectedCollectionId]);
  useEffect(() => {
    if (!selectedCollectionId || isMobile || !albumSummaryPage.hasMore) return;
    const frame = requestAnimationFrame(() => {
      void fetchDesktopAlbumPage(selectedCollectionId, albumPage + 1).catch(() => undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, [albumPage, albumSummaryPage.hasMore, fetchDesktopAlbumPage, isMobile, selectedCollectionId]);
  useEffect(() => {
    if (!selectedCollectionId || !isMobile) return;
    mobileAlbumCollection.current = selectedCollectionId;
    mobileAlbumNextPage.current = 0;
    mobileAlbumHasMoreRef.current = false;
    setMobileAlbumItems([]);
    setMobileAlbumHasMore(false);
    setMobileAlbumLoadError(undefined);
    void loadMobileAlbumChunk(selectedCollectionId, true);
  }, [isMobile, loadMobileAlbumChunk, selectedCollectionId]);
  useEffect(() => {
    if (selectedCollectionId && activeDialog === 'DELETED_MEMORIES') void loadDeletedMemories(selectedCollectionId);
  }, [activeDialog, loadDeletedMemories, selectedCollectionId]);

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
      let albumId: number;
      if (memoryAlbumChoice === 'NEW') {
        const album = await api.createAlbum(session.accessToken, selected.id, newAlbumName, '');
        albumId = album.id;
        setSelectedAlbumId(album.id);
      } else {
        albumId = memoryAlbumChoice;
      }

      if (files.length === 0) {
        await api.createMemory(session.accessToken, selected.id, title, description || undefined, albumId);
      } else {
        await mapWithConcurrency(files, 3, async (file) => {
          const memory = await api.createMemory(session.accessToken, selected.id, title, description || undefined, albumId);
          const upload = await api.createUpload(session.accessToken, selected.id, memory.id, file);
          await api.uploadFile(session.accessToken, selected.id, memory.id, upload.assetId, file);
          await api.completeUpload(session.accessToken, selected.id, memory.id, upload.assetId);
        });
      }
      setTitle(''); setDescription(''); setFiles([]); setMemoryAlbumChoice('NEW'); setNewAlbumName(''); if (fileInput.current) fileInput.current.value = '';
      await loadAlbums(selected.id); revalidateVisibleData(selected.id); setActiveDialog(undefined);
    } catch (reason) { handleRequestError(reason, 'Не вдалося зберегти спогад.'); await loadMemories(selected.id, true); }
    finally { setSaving(false); }
  }
  async function createStandaloneAlbum(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return;
    setSaving(true); setError(undefined);
    try {
      await api.createAlbum(session.accessToken, selected.id, standaloneAlbumName, '');
      desktopAlbumSummaryCache.current.clear();
      setStandaloneAlbumName('');
      await loadAlbums(selected.id);
      await loadAlbumSummaries(selected.id, albumPage, true);
      setActiveDialog(undefined);
    } catch (reason) { handleRequestError(reason, 'Не вдалося створити альбом.'); }
    finally { setSaving(false); }
  }
  async function grantUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return; setSaving(true); setError(undefined);
    try { await api.grantUserAccess(session.accessToken, selected.id, platform ? accessSubject : accessEmail, accessPermission); feedCache.current.clear(); desktopAlbumSummaryCache.current.clear(); setAccessEmail(''); setAccessSubject(''); await loadCollections(); setActiveDialog(undefined); }
    catch (reason) { handleRequestError(reason, 'Не вдалося надати доступ.'); }
    finally { setSaving(false); }
  }
  async function grantRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return; setSaving(true); setError(undefined);
    try { await api.grantRoleAccess(session.accessToken, selected.id, role, rolePermission); feedCache.current.clear(); desktopAlbumSummaryCache.current.clear(); await loadCollections(); setActiveDialog(undefined); }
    catch (reason) { handleRequestError(reason, 'Не вдалося надати доступ.'); }
    finally { setSaving(false); }
  }
  function requestMemoryDeletion(memory: Memory) {
    setMemoryToDelete(memory);
    setActiveDialog(selectedAlbumId !== undefined && selectedAlbumId !== 0 && memory.albumIds.filter((albumId) => albumId !== 0).length > 1
      ? 'DELETE_MEMORY_FROM_ALBUM' : 'DELETE_MEMORY');
  }
  const requestAlbumDrop = useCallback((target: Album) => {
    const memory = draggedMemoryRef.current;
    if (!memory) return;
    const mode = memory.albumIds.includes(target.id) ? 'ALREADY_THERE'
      : memory.albumIds.includes(0) ? 'FROM_NO_ALBUM'
        : target.noAlbum ? 'TO_NO_ALBUM' : 'CHOICE';
    setAlbumMembershipChange({ memory, target, mode });
    draggedMemoryRef.current = undefined;
    setActiveDialog('ALBUM_MEMBERSHIP');
  }, []);
  async function changeAlbumMembership(operation: 'ADD' | 'MOVE') {
    if (!selected || !albumMembershipChange) return;
    setSaving(true); setError(undefined);
    try {
      const updated = await api.updateAlbumMembership(session.accessToken, selected.id, albumMembershipChange.memory.id, albumMembershipChange.target.id, operation);
      replaceMemoryInFeeds(updated);
      const changes = new Map<number, number>();
      albumMembershipChange.memory.albumIds.filter((id) => !updated.albumIds.includes(id)).forEach((id) => changes.set(id, -1));
      updated.albumIds.filter((id) => !albumMembershipChange.memory.albumIds.includes(id)).forEach((id) => changes.set(id, 1));
      adjustAlbumCounts(changes);
      void loadAlbumSummaries(selected.id, albumPage, true);
      setActiveDialog(undefined); setAlbumMembershipChange(undefined);
    } catch (reason) { handleRequestError(reason, 'Не вдалося змінити альбоми спогаду.'); }
    finally { setSaving(false); }
  }
  useEffect(() => {
    const rememberDraggedMemory = (event: Event) => { draggedMemoryRef.current = (event as CustomEvent<Memory>).detail; };
    const showDragPreview = (event: Event) => setDragPreview((event as CustomEvent<{ memory: Memory; x: number; y: number }>).detail);
    const moveDragPreview = (event: DragEvent) => setDragPreview((current) => current && { ...current, x: event.clientX, y: event.clientY });
    let touchAlbumCard: HTMLElement | undefined;
    const clearTouchAlbum = () => {
      touchAlbumCard?.classList.remove('touch-receiving-drop');
      touchAlbumCard = undefined;
    };
    const albumAt = (x: number, y: number) => {
      const card = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-album-id]');
      const album = card && albumSummaryPage.items.find((candidate) => candidate.id === Number(card.dataset.albumId));
      const nextTouchAlbumCard = album && card ? card : undefined;
      if (nextTouchAlbumCard !== touchAlbumCard) {
        clearTouchAlbum();
        touchAlbumCard = nextTouchAlbumCard;
        touchAlbumCard?.classList.add('touch-receiving-drop');
      }
      return album;
    };
    let activeTouchDrag: MemoryTouchDrag | undefined;
    let autoScrollFrame: number | undefined;
    const stopTouchAutoScroll = () => {
      activeTouchDrag = undefined;
      if (autoScrollFrame !== undefined) window.cancelAnimationFrame(autoScrollFrame);
      autoScrollFrame = undefined;
    };
    const autoScrollTouchDrag = () => {
      autoScrollFrame = undefined;
      if (!activeTouchDrag) return;
      const edge = 88;
      const topDistance = activeTouchDrag.y;
      const bottomDistance = window.innerHeight - activeTouchDrag.y;
      const amount = topDistance < edge ? -Math.ceil((edge - topDistance) / 8) : bottomDistance < edge ? Math.ceil((edge - bottomDistance) / 8) : 0;
      if (!amount) return;
      window.scrollBy({ top: amount, behavior: 'auto' });
      albumAt(activeTouchDrag.x, activeTouchDrag.y);
      autoScrollFrame = window.requestAnimationFrame(autoScrollTouchDrag);
    };
    const startTouchAutoScroll = () => {
      if (autoScrollFrame === undefined) autoScrollFrame = window.requestAnimationFrame(autoScrollTouchDrag);
    };
    const hideDragPreview = () => { setDragPreview(undefined); clearTouchAlbum(); };
    const moveTouchDragPreview = (event: Event) => { const detail = (event as CustomEvent<MemoryTouchDrag>).detail; activeTouchDrag = detail; setDragPreview(detail); albumAt(detail.x, detail.y); startTouchAutoScroll(); };
    const endTouchDrag = (event: Event) => { const detail = (event as CustomEvent<MemoryTouchDrag>).detail; stopTouchAutoScroll(); const album = albumAt(detail.x, detail.y); hideDragPreview(); if (album) requestAlbumDrop(album); };
    const dropIntoAlbum = (event: Event) => { hideDragPreview(); requestAlbumDrop((event as CustomEvent<Album>).detail); };
    window.addEventListener('gugum-memory-drag', rememberDraggedMemory);
    window.addEventListener('gugum-memory-drag-preview', showDragPreview);
    window.addEventListener('dragover', moveDragPreview);
    window.addEventListener('gugum-memory-drag-end', hideDragPreview);
    window.addEventListener('gugum-memory-touch-drag-start', moveTouchDragPreview);
    window.addEventListener('gugum-memory-touch-drag-move', moveTouchDragPreview);
    window.addEventListener('gugum-memory-touch-drag-end', endTouchDrag);
    window.addEventListener('gugum-album-drop', dropIntoAlbum);
    return () => { stopTouchAutoScroll(); clearTouchAlbum(); window.removeEventListener('gugum-memory-drag', rememberDraggedMemory); window.removeEventListener('gugum-memory-drag-preview', showDragPreview); window.removeEventListener('dragover', moveDragPreview); window.removeEventListener('gugum-memory-drag-end', hideDragPreview); window.removeEventListener('gugum-memory-touch-drag-start', moveTouchDragPreview); window.removeEventListener('gugum-memory-touch-drag-move', moveTouchDragPreview); window.removeEventListener('gugum-memory-touch-drag-end', endTouchDrag); window.removeEventListener('gugum-album-drop', dropIntoAlbum); };
  }, [albumSummaryPage.items, requestAlbumDrop]);
  async function updateMemoryDetails(memoryId: number, updatedTitle: string, updatedDescription: string) {
    if (!selected) return;
    try {
      const updated = await api.updateMemory(session.accessToken, selected.id, memoryId, updatedTitle, updatedDescription || undefined);
      replaceMemoryInFeeds(updated);
      revalidateVisibleData(selected.id);
    }
    catch (reason) { handleRequestError(reason, 'Не вдалося оновити спогад.'); throw reason; }
  }
  function toggleMemorySelection(memoryId: number) {
    setSelectedMemoryIds((current) => {
      const next = new Set(current);
      if (next.has(memoryId)) next.delete(memoryId); else next.add(memoryId);
      return next;
    });
  }
  async function selectCurrentAlbumMemories() {
    if (!selected || selectedAlbumId === undefined) return;
    try {
      setSelectedMemoryIds(new Set(await api.listAlbumMemorySelection(session.accessToken, selected.id, selectedAlbumId)));
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося вибрати спогади з цього альбому.');
    }
  }
  function toggleDeletedMemorySelection(memoryId: number) {
    setSelectedDeletedMemoryIds((current) => {
      const next = new Set(current);
      if (next.has(memoryId)) next.delete(memoryId); else next.add(memoryId);
      return next;
    });
  }
  async function restoreDeletedMemories(memoryIds: number[]) {
    if (!selected || memoryIds.length === 0) return;
    setSaving(true);
    setError(undefined);
    try {
      const restored = await Promise.all(memoryIds.map((memoryId) =>
        api.restoreMemory(session.accessToken, selected.id, memoryId)));
      setSelectedDeletedMemoryIds(new Set());
      setDeletedMemories((current) => current.filter((memory) => !memoryIds.includes(memory.id)));
      restored.forEach((memory) => adjustAlbumCounts(new Map(memory.albumIds.map((albumId) => [albumId, 1]))));
      revalidateVisibleData(selected.id);
      void loadDeletedMemories(selected.id, true);
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося відновити вибрані спогади.');
      await loadDeletedMemories(selected.id, true);
    } finally {
      setSaving(false);
    }
  }
  function requestPermanentDeletion(memory: DeletedMemory) {
    setDeletedMemoryToDelete(memory);
    setError(undefined);
    setActiveDialog('PERMANENTLY_DELETE_MEMORY');
  }
  function requestSelectedPermanentDeletion() {
    if (selectedDeletedMemoryIds.size === 0) return;
    setError(undefined);
    setActiveDialog('PERMANENTLY_DELETE_MEMORIES');
  }
  async function permanentlyDeleteMemories(memoryIds: number[]) {
    if (!selected || memoryIds.length === 0) return;
    setSaving(true);
    setError(undefined);
    try {
      await Promise.all(memoryIds.map((memoryId) =>
        api.permanentlyDeleteMemory(session.accessToken, selected.id, memoryId)));
      setSelectedDeletedMemoryIds(new Set());
      setDeletedMemoryToDelete(undefined);
      setActiveDialog('DELETED_MEMORIES');
      setDeletedMemories((current) => current.filter((memory) => !memoryIds.includes(memory.id)));
      void loadDeletedMemories(selected.id, true);
      void loadAlbumSummaries(selected.id, albumPage, true);
    } catch (reason) {
      handleRequestError(reason, 'Не вдалося остаточно видалити спогади. Спробуйте ще раз.');
      await loadDeletedMemories(selected.id, true);
    } finally {
      setSaving(false);
    }
  }
  function requestSelectedMemoriesDeletion() {
    if (selectedMemoryIds.size > 0) setActiveDialog('DELETE_MEMORIES');
  }
  async function requestBulkAlbumMembership() {
    if (selectedMemoryIds.size === 0) return;
    if (selected) await loadAlbums(selected.id);
    const firstNamedAlbum = albums.find((album) => !album.noAlbum);
    setBulkAlbumTargetId(firstNamedAlbum?.id ?? 0);
    setBulkAlbumOperation(firstNamedAlbum ? 'ADD' : 'MOVE');
    setError(undefined);
    setActiveDialog('BULK_ALBUM_MEMBERSHIP');
  }
  async function changeSelectedAlbumMemberships() {
    if (!selected || selectedMemoryIds.size === 0) return;
    const target = albums.find((album) => album.id === bulkAlbumTargetId);
    if (!target) return;
    const operation = target.noAlbum ? 'MOVE' : bulkAlbumOperation;
    const memoryIds = [...selectedMemoryIds];
    setSaving(true); setError(undefined);
    try {
      const updated = await Promise.all(memoryIds.map((memoryId) => api.updateAlbumMembership(session.accessToken, selected.id, memoryId, target.id, operation)));
      updated.forEach((memory, index) => {
        const previous = allMemories.find((candidate) => candidate.id === memoryIds[index]);
        replaceMemoryInFeeds(memory);
        const changes = new Map<number, number>();
        previous?.albumIds.filter((id) => !memory.albumIds.includes(id)).forEach((id) => changes.set(id, -1));
        memory.albumIds.filter((id) => !previous?.albumIds.includes(id)).forEach((id) => changes.set(id, 1));
        adjustAlbumCounts(changes);
      });
      void loadAlbumSummaries(selected.id, albumPage, true);
      setActiveDialog(undefined);
    } catch (reason) { handleRequestError(reason, 'Не вдалося змінити альбоми вибраних спогадів.'); await loadMemories(selected.id, true); }
    finally { setSaving(false); }
  }
  function downloadSelectedMemories() {
    if (!selected || selectedDownloadCount === 0) return;
    void api.downloadArchive(session.accessToken, selected.id, [...selectedMemoryIds])
      .catch((reason) => handleRequestError(reason, 'Не вдалося завантажити вибрані спогади.'));
  }
  function downloadMemoryAsset(memory: Memory, asset: Asset) {
    if (!selected || asset.status !== 'READY') return;
    void api.downloadUrl(session.accessToken, selected.id, memory.id, asset.id)
      .then(({ downloadUrl }) => {
        const link = document.createElement('a');
        link.href = downloadUrl;
        link.download = asset.filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
      })
      .catch((reason) => handleRequestError(reason, 'Не вдалося підготувати файл до завантаження.'));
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
      removeMemoryFromFeeds(memoryToDelete.id);
      adjustAlbumCounts(new Map(memoryToDelete.albumIds.map((albumId) => [albumId, -1])));
      setSelectedMemoryIds((current) => { const next = new Set(current); next.delete(memoryToDelete.id); return next; });
      void loadAlbumSummaries(selected.id, albumPage, true);
      setMemoryToDelete(undefined); setMemoryToView(undefined); setActiveDialog(undefined);
      requestAnimationFrame(() => window.scrollTo(0, scrollPosition));
    }
    catch (reason) { handleRequestError(reason, 'Не вдалося видалити спогад.'); }
    finally { setSaving(false); }
  }
  async function removeMemoryFromAlbum() {
    if (!selected || !memoryToDelete || selectedAlbumId === undefined) return;
    setSaving(true); setError(undefined);
    try {
      const updated = await api.updateAlbumMembership(session.accessToken, selected.id, memoryToDelete.id, selectedAlbumId, 'REMOVE_FROM_ALBUM');
      replaceMemoryInFeeds(updated);
      const changes = new Map<number, number>();
      memoryToDelete.albumIds.filter((id) => !updated.albumIds.includes(id)).forEach((id) => changes.set(id, -1));
      updated.albumIds.filter((id) => !memoryToDelete.albumIds.includes(id)).forEach((id) => changes.set(id, 1));
      adjustAlbumCounts(changes);
      void loadAlbumSummaries(selected.id, albumPage, true);
      setMemoryToDelete(undefined); setMemoryToView(undefined); setActiveDialog(undefined);
    } catch (reason) { handleRequestError(reason, 'Не вдалося прибрати спогад з альбому.'); }
    finally { setSaving(false); }
  }
  async function deleteSelectedMemories() {
    if (!selected || selectedMemoryIds.size === 0) return;
    const ids = [...selectedMemoryIds];
    setSaving(true); setError(undefined);
    try {
      const scrollPosition = window.scrollY;
      await Promise.all(ids.map((memoryId) => api.deleteMemory(session.accessToken, selected.id, memoryId)));
      ids.forEach((memoryId) => {
        const memory = allMemories.find((candidate) => candidate.id === memoryId);
        removeMemoryFromFeeds(memoryId);
        if (memory) adjustAlbumCounts(new Map(memory.albumIds.map((albumId) => [albumId, -1])));
      });
      void loadAlbumSummaries(selected.id, albumPage, true);
      setSelectedMemoryIds(new Set()); setActiveDialog(undefined);
      requestAnimationFrame(() => window.scrollTo(0, scrollPosition));
    }
    catch (reason) { handleRequestError(reason, 'Не вдалося видалити вибрані спогади.'); await loadMemories(selected.id, true); }
    finally { setSaving(false); }
  }
  async function revokeAccess() {
    if (!selected || !accessGrantToDelete) return;
    setSaving(true); setError(undefined);
    try { await api.revokeAccess(session.accessToken, selected.id, accessGrantToDelete.id); feedCache.current.clear(); desktopAlbumSummaryCache.current.clear(); await loadCollections(); setAccessGrantToDelete(undefined); setActiveDialog(undefined); }
    catch (reason) { handleRequestError(reason, 'Не вдалося прибрати доступ.'); }
    finally { setSaving(false); }
  }

  return <><main className="workspace">
    <header className="app-header"><button type="button" className="workspace-icon-action hub-back-action" onClick={onBackToHub} aria-label="До сервісів" title="До сервісів">‹</button><div className="app-brand"><img className="app-logo" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="Логотип Gugum" /><h1>Сімейні спогади</h1></div><div className="account"><span>{session.email} · {session.role === 'OWNER' ? 'власник' : 'учасник'}</span><button type="button" className="workspace-icon-action logout-action" onClick={onLogout} aria-label="Вийти" title="Вийти"><LogoutIcon /></button></div></header>
    <section className="collection-layout">
      <aside className="collection-sidebar"><div className="section-heading"><h2>Колекції</h2><button type="button" className="icon-button" onClick={() => setActiveDialog('COLLECTION')} aria-label="Створити колекцію">+</button></div>
        <CollectionSlider collections={collections} selectedCollectionId={selectedCollectionId} onSelect={setSelectedCollectionId} />
      </aside>
      <div className="collection-content">
        {!selected && !loading && error && <p className="form-error" role="alert">{error}</p>}
        {!selected && loading && <p className="muted">Завантажуємо колекції…</p>}
        {selected && <><section className="section-heading collection-title"><div><p className="eyebrow">{selected.global ? 'Спільна колекція' : 'Колекція'}</p><h2>{selected.name}</h2>{selected.description && <p className="muted">{selected.description}</p>}</div>{(selected.canManage || selected.canContribute) && <div className="collection-title-actions">{selected.canContribute && <button type="button" className="workspace-icon-action deleted-memories-action" onClick={() => setActiveDialog('DELETED_MEMORIES')} aria-label="Відкрити видалені спогади" title="Видалені спогади"><DeletedMemoriesIcon /></button>}{selected.canManage && <button type="button" className="workspace-icon-action collection-access-button" onClick={() => setActiveDialog('ACCESS')} aria-label="Керувати доступом" title="Керувати доступом"><AccessIcon /></button>}</div>}</section>
          {selected.canContribute && <section className="action-banner"><div><p className="eyebrow">Новий спогад</p><h2>Збережіть момент</h2></div><button type="button" className="workspace-icon-action add-memory-action" onClick={() => { void loadAlbums(selected.id).then(() => { setMemoryAlbumChoice(selectedAlbumId ?? 0); setActiveDialog('MEMORY'); }); }} aria-label="Додати спогад" title="Додати спогад"><AddMemoryIcon /></button></section>}
          <section className="albums-section"><div className="section-heading"><div><p className="eyebrow">Альбоми</p></div><div className="album-actions"><button type="button" className={allAlbumsSelected ? 'secondary all-albums-button active' : 'secondary all-albums-button'} onClick={showAllMemories} aria-pressed={allAlbumsSelected}>Усі альбоми</button>{selected.canContribute && <button type="button" className="album-add-action" onClick={() => setActiveDialog('ALBUM')} aria-label="Створити альбом" title="Створити альбом"><AlbumMembershipIcon /></button>}{!isMobile && <div className="album-page-controls" aria-label="Гортання альбомів"><button type="button" className="secondary icon-button" onClick={() => setAlbumPage((current) => Math.max(0, current - 1))} disabled={albumPage === 0} aria-label={`Попередні ${albumsPerPage} альбомів`}>‹</button><span aria-live="polite">{albumPage + 1} / {albumPageCount}</span><button type="button" className="secondary icon-button" onClick={() => setAlbumPage((current) => Math.min(albumPageCount - 1, current + 1))} disabled={albumPage >= albumPageCount - 1} aria-label={`Наступні ${albumsPerPage} альбомів`}>›</button></div>}</div></div>{isMobile ? <MobileAlbumSlider key={selectedCollectionId} albums={mobileAlbumItems} selectedAlbumId={selectedAlbumId} allSelected={allAlbumsSelected} hasMore={mobileAlbumHasMore} loadingMore={loadingMobileAlbums} loadError={mobileAlbumLoadError} onNearEnd={() => { if (selectedCollectionId) void loadMobileAlbumChunk(selectedCollectionId); }} onRetry={() => { if (selectedCollectionId) void loadMobileAlbumChunk(selectedCollectionId); }} onOpen={selectAlbum} /> : <div className="albums-grid">{visibleAlbums.map((album) => <AlbumCard key={album.id} album={album} selected={album.id === selectedAlbumId} allSelected={allAlbumsSelected} onOpen={() => selectAlbum(album.id)} />)}</div>}</section>
          <section className={memoryView === 'LATEST' ? 'memory-feed latest-memory-feed' : 'memory-feed'} aria-label={`Спогади в колекції ${selected.name}`}>
            <div className="section-heading memories-heading">
              <div><p className="eyebrow">Огляд колекції</p></div>
              <div className="collection-overview-actions">{memoryView === 'ALL' && <div className="bulk-action-controls" aria-label="Дії з вибраними спогадами"><span className="bulk-selection-count" aria-live="polite">{selectedMemoryIds.size}</span>{selectedAlbumId !== undefined && <button type="button" className="bulk-icon-action select-all" onClick={() => void selectCurrentAlbumMemories()} aria-label={`Вибрати всі спогади в альбомі ${selectedAlbumName ?? ''}`} title="Вибрати всі спогади в альбомі"><SelectAllIcon /></button>}<button type="button" className="bulk-icon-action" onClick={() => setSelectedMemoryIds(new Set())} disabled={selectedMemoryIds.size === 0} aria-label="Очистити вибір" title="Очистити вибір"><ClearSelectionIcon /></button><button type="button" className="bulk-icon-action download" onClick={downloadSelectedMemories} disabled={selectedDownloadCount === 0} aria-label={`Завантажити файли з вибраних спогадів: ${selectedDownloadCount}`} title="Завантажити вибрані"><DownloadIcon /></button>{selected.canContribute && <button type="button" className="bulk-icon-action album" onClick={() => void requestBulkAlbumMembership()} disabled={selectedMemoryIds.size === 0} aria-label={`Додати або перемістити вибрані спогади до альбому: ${selectedMemoryIds.size}`} title="Додати або перемістити до альбому"><AlbumMembershipIcon /></button>}{selected.canContribute && <button type="button" className="bulk-icon-action danger" onClick={requestSelectedMemoriesDeletion} disabled={selectedMemoryIds.size === 0} aria-label="Видалити вибрані" title="Видалити вибрані"><DeleteIcon /></button>}</div>}{(feedStale || albumSummariesStale) && <span className="cache-stale-notice" role="status">Дані не вдалося оновити</span>}<button type="button" className="secondary collection-refresh-button overview-refresh-button" onClick={() => revalidateVisibleData(selected.id)} disabled={loadingPreview} aria-label="Оновити видимі дані" title="Оновити видимі дані"><span className="collection-refresh-icon" aria-hidden="true">↻</span></button>{!loading && <span className="memory-count">{currentMemoryViewCount}</span>}</div>
            </div>
            <div className="memory-view-controls">
              <div className="view-tabs" role="tablist" aria-label="Вигляд спогадів"><button type="button" role="tab" aria-selected={memoryView === 'LATEST'} className={memoryView === 'LATEST' ? 'active' : ''} onClick={() => setMemoryView('LATEST')}>Останні</button><button type="button" role="tab" aria-selected={memoryView === 'ALL'} className={memoryView === 'ALL' ? 'active' : ''} onClick={() => setMemoryView('ALL')} title={selectedAlbumName}>{selectedAlbumName ?? 'Усі спогади'}</button></div>
              {memoryView === 'ALL' && <label className="media-filter">Тип медіа<select value={mediaTypeFilter} onChange={(event) => setMediaTypeFilter(event.target.value as MediaTypeFilter)}><option value="ALL">Усі типи</option><option value="IMAGE">Зображення</option><option value="VIDEO">Відео</option></select></label>}
            </div>
            {error && <p className="form-error" role="alert">{error}</p>}
            {loading
                ? <p className="muted">Завантажуємо спогади…</p>
                : memoryView === 'LATEST'
                  ? latestMemories.length === 0
                    ? <p className="empty-state">У вибраному альбомі ще немає спогадів.</p>
                    : <MemoryList memories={latestMemories} onOpen={openMemoryViewer} />
                  : allMemoryGridItems.length === 0
                    ? <p className="empty-state">У вибраному альбомі ще немає спогадів.</p>
                    : <MemoryGrid key={`${selectedCollectionId}-${selectedAlbumId ?? 'all'}-${mediaTypeFilter}`} items={allMemoryGridItems} onOpen={openMemoryViewer} onDownload={downloadMemoryAsset} canDelete={selected.canContribute} onDelete={requestMemoryDeletion} selectedMemoryIds={selectedMemoryIds} onToggleSelection={toggleMemorySelection} hasMore={previewHasMore} loadingMore={loadingPreview} loadError={previewLoadError} onNearEnd={loadNextPreviewChunk} onRetry={loadNextPreviewChunk} />}
          </section>
        </>}
      </div>
    </section>
  </main>
    {dragPreview && <div className="memory-drag-preview" style={{ left: dragPreview.x, top: dragPreview.y }} aria-hidden="true">
      <span className="memory-drag-airplane">
        <span className="memory-drag-preview-image">{browseUrl(previewAsset(dragPreview.memory)) ? <img src={browseUrl(previewAsset(dragPreview.memory))} alt="" /> : <span>✦</span>}</span>
        <svg className="memory-drag-airplane-shape" viewBox="0 0 240 160" aria-hidden="true"><path className="airplane-base" d="M10 78 230 8 137 151 105 103Z" /><path className="airplane-top-wing" d="M10 78 230 8 130 89Z" /><path className="airplane-bottom-wing" d="m10 78 120 11-25 14Z" /><path className="airplane-fold-line" d="M10 78 130 89 230 8M130 89l7 62" /></svg>
      </span>
    </div>}
    {activeDialog === 'DELETED_MEMORIES' && selected && <Dialog title="Видалені спогади" onClose={closeDialog} className="deleted-memories-dialog"><div className="deleted-memories-dialog-content">
      {loadingDeleted
        ? <p className="muted">Завантажуємо видалені спогади…</p>
        : <DeletedMemoriesBucket memories={deletedMemories} selectedIds={selectedDeletedMemoryIds} busy={saving}
            onToggle={toggleDeletedMemorySelection}
            onRestore={(memoryId) => void restoreDeletedMemories([memoryId])}
            onRestoreSelected={() => void restoreDeletedMemories([...selectedDeletedMemoryIds])}
            onDelete={requestPermanentDeletion}
            onDeleteSelected={requestSelectedPermanentDeletion} />}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div></Dialog>}
    {activeDialog === 'ALBUM_MEMBERSHIP' && albumMembershipChange && <Dialog title="Змінити альбоми спогаду" onClose={closeDialog}><div className="dialog-form">
      {albumMembershipChange.mode === 'FROM_NO_ALBUM' && <><p>Додати спогад <strong>«{albumMembershipChange.memory.title}»</strong> до альбому <strong>«{albumMembershipChange.target.name}»</strong>?</p><p className="muted">Спогад буде прибрано зі «Спогадів без альбому». Медіафайли не копіюватимуться.</p></>}
      {albumMembershipChange.mode === 'TO_NO_ALBUM' && <><p>Перемістити спогад <strong>«{albumMembershipChange.memory.title}»</strong> до <strong>«{albumMembershipChange.target.name}»</strong>?</p><p className="muted">Його буде прибрано з усіх іменованих альбомів. Копію в «Спогадах без альбому» створити неможливо.</p></>}
      {albumMembershipChange.mode === 'CHOICE' && <><p>Спогад <strong>«{albumMembershipChange.memory.title}»</strong> уже є в іншому альбомі.</p><p className="muted">Можна додати його до «{albumMembershipChange.target.name}» без копіювання медіафайлів або перемістити лише до цього альбому.</p></>}
      {albumMembershipChange.mode === 'ALREADY_THERE' && <><p>Цей спогад уже є в альбомі <strong>«{albumMembershipChange.target.name}»</strong>.</p><p className="muted">Повторно додати той самий спогад до цього альбому неможливо. Переміщення прибере його з інших альбомів.</p></>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Скасувати</button>
        {(albumMembershipChange.mode === 'CHOICE') && <button type="button" className="secondary" onClick={() => void changeAlbumMembership('ADD')} disabled={saving}>{saving ? 'Зберігаємо…' : 'Додати до альбому'}</button>}
        {albumMembershipChange.mode === 'FROM_NO_ALBUM' && <button type="button" onClick={() => void changeAlbumMembership('ADD')} disabled={saving}>{saving ? 'Зберігаємо…' : 'Так, додати'}</button>}
        {albumMembershipChange.mode !== 'FROM_NO_ALBUM' && <button type="button" onClick={() => void changeAlbumMembership('MOVE')} disabled={saving}>{saving ? 'Зберігаємо…' : 'Перемістити сюди'}</button>}
      </div>
    </div></Dialog>}
    {activeDialog === 'BULK_ALBUM_MEMBERSHIP' && selected && <Dialog title="Альбом для вибраних спогадів" onClose={closeDialog}><div className="dialog-form">
      <p>Оберіть альбом і дію для <strong>{selectedMemoryIds.size}</strong> спогадів.</p>
      <label>Альбом<select value={bulkAlbumTargetId} onChange={(event) => { const targetId = Number(event.target.value); setBulkAlbumTargetId(targetId); if (albums.find((album) => album.id === targetId)?.noAlbum) setBulkAlbumOperation('MOVE'); }}><option value={0}>Спогади без альбому</option>{albums.filter((album) => !album.noAlbum).map((album) => <option key={album.id} value={album.id}>{album.name}</option>)}</select></label>
      {bulkAlbumTargetId === 0 ? <p className="muted">Спогади буде переміщено до «Спогадів без альбому».</p> : <label>Дія<select value={bulkAlbumOperation} onChange={(event) => setBulkAlbumOperation(event.target.value as 'ADD' | 'MOVE')}><option value="ADD">Додати</option><option value="MOVE">Перемістити</option></select></label>}
      {bulkAlbumTargetId !== 0 && <p className="muted">{bulkAlbumOperation === 'ADD' ? 'Додати спогади до обраного альбому.' : 'Перемістити спогади до обраного альбому.'}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Скасувати</button><button type="button" onClick={() => void changeSelectedAlbumMemberships()} disabled={saving || selectedMemoryIds.size === 0}>{saving ? 'Зберігаємо…' : bulkAlbumTargetId === 0 || bulkAlbumOperation === 'MOVE' ? 'Перемістити' : 'Додати'}</button></div>
    </div></Dialog>}
    {activeDialog === 'DELETE_MEMORY_FROM_ALBUM' && memoryToDelete && <Dialog title="Прибрати або видалити спогад" onClose={closeDialog}><div className="dialog-form">
      <p>Спогад <strong>«{memoryToDelete.title}»</strong> є ще в інших альбомах.</p><p className="muted">Можна прибрати його лише з цього альбому або назавжди видалити спогад і всі медіафайли звідусіль.</p>{error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Скасувати</button><button type="button" className="secondary" onClick={() => void removeMemoryFromAlbum()} disabled={saving}>{saving ? 'Прибираємо…' : 'Прибрати лише з цього альбому'}</button><button type="button" className="danger-button" onClick={() => void deleteMemory()} disabled={saving}>{saving ? 'Переміщуємо…' : 'Перемістити у видалені'}</button></div>
    </div></Dialog>}
    {memoryToView && <MemoryViewer memory={memoryToView.memory} memories={memoryView === 'LATEST' ? latestMemories : allMemories} albumName={albums.filter((album) => memoryToView.memory.albumIds.includes(album.id)).map((album) => album.name).join(', ')} position={viewerAlbumMemoryIds ? (() => { const current = viewerAlbumMemoryIds.indexOf(memoryToView.memory.id) + 1; return current > 0 ? { current, total: viewerAlbumMemoryIds.length } : undefined; })() : undefined} selectedAssetId={memoryToView.assetId} canEdit={Boolean(selected?.canContribute)} canDelete={Boolean(selected?.canContribute)} onClose={() => { cancelFocusedPrefetches(); prefetchedFocusedMemories.current.clear(); setMemoryToView(undefined); }} onSelectMemory={(memory, asset) => openMemoryViewer(memory, asset)} onRequestNextMemory={memoryView === 'ALL' && previewHasMore ? openNextViewerMemory : undefined} onOriginalLoaded={(memory) => prefetchFocusedNeighbors(memory, memoryView === 'LATEST' ? latestMemories : allMemories)} onRefreshAsset={refreshFocusedAsset} onUpdate={(updatedTitle, updatedDescription) => updateMemoryDetails(memoryToView.memory.id, updatedTitle, updatedDescription)} onDownload={downloadMemoryAsset} onDelete={() => { cancelFocusedPrefetches(); prefetchedFocusedMemories.current.clear(); requestMemoryDeletion(memoryToView.memory); setMemoryToView(undefined); }} />}
    {activeDialog === 'ALBUM' && selected && <Dialog title="Новий альбом" onClose={closeDialog}><form onSubmit={createStandaloneAlbum} className="form-stack dialog-form"><p className="muted">Створіть порожній альбом у колекції «{selected.name}». Додати до нього спогади можна пізніше.</p><label>Назва альбому<input value={standaloneAlbumName} onChange={(event) => setStandaloneAlbumName(event.target.value)} required maxLength={255} autoFocus /></label>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Скасувати</button><button type="submit" disabled={saving}>{saving ? 'Створюємо…' : 'Створити альбом'}</button></div></form></Dialog>}
    {activeDialog === 'COLLECTION' && <Dialog title="Нова колекція" onClose={closeDialog}><form onSubmit={createCollection} className="form-stack dialog-form"><p className="muted">Створіть окремий простір для приватних або тематичних спогадів. Ви зможете налаштувати доступ після створення.</p><label>Назва<input value={newCollectionName} onChange={(event) => setNewCollectionName(event.target.value)} required maxLength={255} autoFocus /></label><label>Опис<textarea value={newCollectionDescription} onChange={(event) => setNewCollectionDescription(event.target.value)} maxLength={1000} rows={3} /></label>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Скасувати</button><button type="submit" disabled={saving}>{saving ? 'Створюємо…' : 'Створити колекцію'}</button></div></form></Dialog>}
    {activeDialog === 'MEMORY' && selected && <Dialog title="Новий спогад" onClose={closeDialog}><form onSubmit={createMemory} className="form-stack dialog-form"><p className="muted">Спогад буде додано до колекції «{selected.name}». Оберіть наявний альбом або створіть новий.</p><label>Альбом<select value={memoryAlbumChoice} onChange={(event) => setMemoryAlbumChoice(event.target.value === 'NEW' ? 'NEW' : Number(event.target.value))}><option value="NEW">Створити новий альбом</option>{albums.map((album) => <option key={album.id} value={album.id}>{album.name}</option>)}</select></label>{memoryAlbumChoice === 'NEW' && <label>Назва нового альбому<input value={newAlbumName} onChange={(event) => setNewAlbumName(event.target.value)} required maxLength={255} autoFocus /></label>}<label>Назва спогаду<input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={255} autoFocus={memoryAlbumChoice !== 'NEW'} /></label><label>Опис (необов’язково)<textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={4000} rows={4} /></label><label className={files.length > 0 ? 'media-upload-field has-files' : 'media-upload-field'}><span className="media-upload-label">Зображення або відео</span><span className="media-upload-dropzone"><span className="media-upload-icon"><MediaUploadIcon /></span><span className="media-upload-copy"><strong>{files.length > 0 ? `Вибрано файлів: ${files.length}` : 'Оберіть медіафайли'}</strong><small>{files.length > 0 ? files.slice(0, 2).map((file) => file.name).join(' · ') + (files.length > 2 ? ` та ще ${files.length - 2}` : '') : 'Фото й відео — можна вибрати кілька'}</small></span><span className="media-upload-action">Обрати</span></span><input ref={fileInput} className="media-upload-native-input" type="file" accept="image/*,video/*" multiple onChange={(event) => setFiles(Array.from(event.target.files ?? []))} /></label>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Скасувати</button><button type="submit" disabled={saving}>{saving ? 'Завантажуємо медіа…' : files.length > 1 ? 'Зберегти спогади' : 'Зберегти спогад'}</button></div></form></Dialog>}
    {activeDialog === 'ACCESS' && selected && <Dialog title="Доступ до колекції" onClose={closeDialog}><div className="dialog-form"><p className="muted">Надайте перегляд або можливість додавати спогади. Зміни застосовуються одразу.</p><section className="current-access"><h3>Поточний доступ</h3><ul><li><strong>{selected.global ? 'Уся сім’я' : selected.createdByEmail}</strong> — {selected.global ? 'перегляд і додавання за замовчуванням' : 'власник колекції'}</li>{selected.accessList.map((grant) => <li className="current-access-grant" key={grant.id}><span><strong>{grant.userEmail ?? (grant.role === 'MEMBER' ? 'Усі учасники' : 'Усі власники')}</strong> — {permissionLabel(grant.permission)}</span><button type="button" className="danger-link" onClick={() => requestAccessRevocation(grant)}>Видалити</button></li>)}</ul></section><section className="dialog-access-section"><h3>Користувач</h3><form onSubmit={grantUser} className="form-stack">{platform ? <><p className="muted">{directoryError ? 'Не вдалося завантажити користувачів платформи.' : 'Оберіть користувача, який уже увійшов до Gugum.'}</p><label>Користувач<select value={accessSubject} onChange={(event) => setAccessSubject(event.target.value)} required><option value="">Оберіть користувача</option>{eligibleUsers.map((user) => <option key={user.subject} value={user.subject}>{user.name ? `${user.name} · ${user.email}` : user.email}</option>)}</select></label></> : <><label>Електронна пошта<input list="family-users" type="email" placeholder="user@example.com" value={accessEmail} onChange={(event) => setAccessEmail(event.target.value)} required autoFocus /></label><datalist id="family-users">{users.map((user) => <option key={user.id} value={user.email}>{user.role === 'OWNER' ? 'Власник' : 'Учасник'}</option>)}</datalist></>}<label>Рівень доступу<select value={accessPermission} onChange={(event) => setAccessPermission(event.target.value as 'VIEW' | 'CONTRIBUTE')}><option value="VIEW">Лише перегляд</option><option value="CONTRIBUTE">Перегляд і додавання</option></select></label>{userAccessBlockReason && <p className="access-notice" role="status">{userAccessBlockReason}</p>}<button disabled={saving || Boolean(userAccessBlockReason)}>Додати користувача</button></form></section><section className="dialog-access-section"><h3>Роль</h3><form onSubmit={grantRole} className="form-stack"><label>Кому<select value={role} onChange={(event) => setRole(event.target.value as 'OWNER' | 'MEMBER')}><option value="MEMBER">Усі учасники</option><option value="OWNER">Усі власники</option></select></label><label>Рівень доступу<select value={rolePermission} onChange={(event) => setRolePermission(event.target.value as 'VIEW' | 'CONTRIBUTE')}><option value="VIEW">Лише перегляд</option><option value="CONTRIBUTE">Перегляд і додавання</option></select></label>{roleAccessBlockReason && <p className="access-notice" role="status">{roleAccessBlockReason}</p>}<button className="secondary" disabled={saving || Boolean(roleAccessBlockReason)}>Додати роль</button></form></section>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Готово</button></div></div></Dialog>}
    {activeDialog === 'DELETE_ACCESS' && accessGrantToDelete && <Dialog title="Прибрати доступ" onClose={closeDialog}><div className="dialog-form"><p>Прибрати право <strong>{permissionLabel(accessGrantToDelete.permission)}</strong> для <strong>{accessGrantToDelete.userEmail ?? (accessGrantToDelete.role === 'MEMBER' ? 'усіх учасників' : 'усіх власників')}</strong>?</p><p className="muted">Користувачі, які мають доступ через інші права, збережуть його.</p>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Скасувати</button><button type="button" className="danger-button" onClick={() => void revokeAccess()} disabled={saving}>{saving ? 'Видаляємо…' : 'Так, прибрати'}</button></div></div></Dialog>}
    {activeDialog === 'DELETE_MEMORY' && memoryToDelete && <Dialog title="Перемістити у видалені" onClose={closeDialog}><div className="dialog-form"><p>Перемістити спогад <strong>«{memoryToDelete.title}»</strong> у видалені?</p><p className="muted">Спогад і його медіафайли зникнуть зі звичайного перегляду. Їх можна буде відновити протягом 7 днів, після чого вони будуть видалені назавжди.</p>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Скасувати</button><button type="button" className="danger-button" onClick={() => void deleteMemory()} disabled={saving}>{saving ? 'Переміщуємо…' : 'Так, перемістити'}</button></div></div></Dialog>}
    {activeDialog === 'DELETE_MEMORIES' && <Dialog title="Перемістити вибрані у видалені" onClose={closeDialog}><div className="dialog-form"><p>Перемістити вибрані спогади: <strong>{selectedMemoryIds.size}</strong>?</p><p className="muted">Вони зникнуть зі звичайного перегляду. Їх можна буде відновити протягом 7 днів, після чого спогади та медіафайли будуть видалені назавжди.</p>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Скасувати</button><button type="button" className="danger-button" onClick={() => void deleteSelectedMemories()} disabled={saving}>{saving ? 'Переміщуємо…' : 'Так, перемістити вибрані'}</button></div></div></Dialog>}
    {activeDialog === 'PERMANENTLY_DELETE_MEMORY' && deletedMemoryToDelete && <Dialog title="Видалити назавжди" onClose={closeDialog}><div className="dialog-form"><p>Назавжди видалити спогад <strong>«{deletedMemoryToDelete.title}»</strong>?</p><p className="muted">Усі прикріплені медіафайли також буде видалено зі сховища. Відновити цей спогад після підтвердження неможливо.</p>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Скасувати</button><button type="button" className="danger-button" onClick={() => void permanentlyDeleteMemories([deletedMemoryToDelete.id])} disabled={saving}>{saving ? 'Видаляємо назавжди…' : 'Так, видалити назавжди'}</button></div></div></Dialog>}
    {activeDialog === 'PERMANENTLY_DELETE_MEMORIES' && <Dialog title="Видалити вибрані назавжди" onClose={closeDialog}><div className="dialog-form"><p>Назавжди видалити вибрані спогади: <strong>{selectedDeletedMemoryIds.size}</strong>?</p><p className="muted">Усі їхні медіафайли також буде видалено зі сховища. Цю дію неможливо скасувати.</p>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="secondary" onClick={closeDialog}>Скасувати</button><button type="button" className="danger-button" onClick={() => void permanentlyDeleteMemories([...selectedDeletedMemoryIds])} disabled={saving}>{saving ? 'Видаляємо назавжди…' : 'Так, видалити вибрані'}</button></div></div></Dialog>}
  </>;
}

const App = () => {
  const [session, setSession] = useState<Session | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>();
  const [authError, setAuthError] = useState<string>();
  const [activeArea, setActiveArea] = useState<AppArea>('HUB');
  const [loginNotice, setLoginNotice] = useState<string>();
  useEffect(() => {
    let cancelled = false;
    async function initialize() {
      try {
        const mode = await api.authMode();
        if (mode.mode !== 'local' && mode.mode !== 'platform') throw new Error('Unknown authentication mode');
        setPlatformAuth(mode.mode === 'platform');
        const existing = mode.mode === 'platform' ? await api.currentUser() : (() => {
          const stored = localStorage.getItem(sessionStorageKey);
          return stored ? JSON.parse(stored) as Session : null;
        })();
        if (cancelled) return;
        if (mode.mode === 'platform') localStorage.removeItem(sessionStorageKey);
        setAuthMode(mode); setSession(existing);
        setActiveArea(existing?.role === 'OWNER' && isAdminLocation() ? 'ADMIN' : readSavedNavigation(existing?.email)?.area ?? 'HUB');
      } catch {
        if (!cancelled) setAuthError('Не вдалося підтвердити обліковий запис. Оновіть сторінку або зверніться до адміністратора.');
      }
    }
    void initialize();
    return () => { cancelled = true; };
  }, []);
  function login(nextSession: Session) { localStorage.setItem(sessionStorageKey, JSON.stringify(nextSession)); sessionStorage.removeItem(navigationStorageKey); setActiveArea(nextSession.role === 'OWNER' && isAdminLocation() ? 'ADMIN' : 'HUB'); setLoginNotice(undefined); setSession(nextSession); }
  function logout() {
    localStorage.removeItem(sessionStorageKey); sessionStorage.removeItem(navigationStorageKey); setActiveArea('HUB'); setLoginNotice(undefined); setSession(null);
    if (authMode?.mode === 'platform' && authMode.logoutUrl) window.location.assign(authMode.logoutUrl);
  }
  const expireSession = useCallback(() => { localStorage.removeItem(sessionStorageKey); sessionStorage.removeItem(navigationStorageKey); setActiveArea('HUB'); setLoginNotice('Сеанс завершився або доступ більше не дійсний. Увійдіть ще раз.'); setSession(null); }, []);
  useEffect(() => {
    const applyLocation = () => setActiveArea(session?.role === 'OWNER' && isAdminLocation() ? 'ADMIN' : readSavedNavigation(session?.email)?.area ?? 'HUB');
    window.addEventListener('popstate', applyLocation);
    if (session?.role !== 'OWNER' && isAdminLocation()) window.history.replaceState(null, '', appPath());
    return () => window.removeEventListener('popstate', applyLocation);
  }, [session]);
  const openMemories = () => {
    if (!session) return;
    saveNavigation({ email: session.email, area: 'MEMORIES' });
    setActiveArea('MEMORIES');
  };
  const backToHub = () => {
    window.history.pushState(null, '', appPath());
    if (session) saveNavigation({ email: session.email, area: 'HUB' });
    setActiveArea('HUB');
  };
  if (authError) return <main className="admin-space"><p role="alert">{authError}</p></main>;
  if (!authMode) return <main className="admin-space"><p>Перевіряємо обліковий запис…</p></main>;
  if (!session && authMode.mode === 'platform') return <main className="admin-space"><p role="alert">Сеанс завершився. Оновіть сторінку, щоб увійти знову.</p></main>;
  if (!session) return <Login onLogin={login} notice={loginNotice} />;
  if (activeArea === 'ADMIN' && session.role === 'OWNER') return <Admin session={session} platform={authMode.mode === 'platform'} onBackToHub={backToHub} onLogout={logout} onUnauthorized={expireSession} />;
  return activeArea === 'MEMORIES'
    ? <Workspace session={session} platform={authMode.mode === 'platform'} initialNavigation={readSavedNavigation(session.email)} onLogout={logout} onUnauthorized={expireSession} onBackToHub={backToHub} onNavigationChange={saveNavigation} />
    : <AppHub session={session} onOpenMemories={openMemories} onLogout={logout} />;
};
export default App;
