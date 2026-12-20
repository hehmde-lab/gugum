import { mediaType } from './shared/mediaType';

export type Session = {
  displayName?: string | null;
  accessToken: string;
  email: string;
  subject?: string;
  role: 'OWNER' | 'MEMBER';
};

export type User = {
  displayName?: string | null;
  id: number;
  email: string;
  role: 'OWNER' | 'MEMBER';
  subject?: string | null;
};

export type CreatedMember = User & { temporaryPassword?: string };
export type EligibleUser = { subject: string; email: string; name: string | null };

export type CollectionAccess = {
  id: number;
  userEmail: string | null;
  userSubject?: string | null;
  role: 'OWNER' | 'MEMBER' | null;
  permission: 'VIEW' | 'CONTRIBUTE';
};

export type Collection = {
  id: number;
  name: string;
  description: string | null;
  global: boolean;
  phone?: boolean;
  createdByEmail: string;
  createdAt: string;
  canManage: boolean;
  canContribute: boolean;
  accessList: CollectionAccess[];
};
export type Album = {
  id: number;
  name: string;
  description: string | null;
  noAlbum: boolean;
  createdByEmail: string;
  createdAt: string;
};
export type AlbumPreview = {
  memoryId: number;
  assetId: string;
  contentType: string;
  viewUrl: string | null;
  expiresAt: string | null;
};
export type AlbumSummary = Album & { activeMemoryCount: number; previews: AlbumPreview[] };
export type AlbumSummaryPage = {
  items: AlbumSummary[];
  page: number;
  size: number;
  totalItems: number;
  hasMore: boolean;
};

export type Asset = {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  capturedAt?: string | null;
  fileModifiedAt?: string | null;
  captureTimeUnzoned?: boolean | null;
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
  cameraMake?: string | null;
  cameraModel?: string | null;
  status: 'PENDING_UPLOAD' | 'READY';
  viewUrl: string | null;
  downloadUrl: string | null;
  previewUrl: string | null;
  previewStatus: 'NOT_REQUESTED' | 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED';
  viewUrlExpiresAt: string | null;
  previewUrlExpiresAt: string | null;
};

export type Memory = {
  id: number;
  albumIds: number[];
  title: string;
  description: string | null;
  createdByEmail: string;
  createdAt: string;
  capturedAt?: string | null;
  fileModifiedAt?: string | null;
  captureTimeUnzoned?: boolean | null;
  assets: Asset[];
};

export type MemoryPreviewItem = { memory: Memory; assetId: string | null };
export type MemoryPreviewChunk = {
  items: MemoryPreviewItem[];
  nextCursor: string | null;
  hasMore: boolean;
  totalItems: number;
};

export type DeletedMemory = Memory & {
  deletedByEmail: string;
  deletedAt: string;
  purgeAt: string;
};

export type DeletedPage = {
  items: DeletedMemory[];
  page: number;
  size: number;
  totalItems: number;
  hasMore: boolean;
};

export type DateRange = { from: string; to: string; zone: string };

function feedQuery(albumId?: number, range?: DateRange) {
  const query = new URLSearchParams();
  if (albumId !== undefined) query.set('albumId', String(albumId));
  if (range?.from) query.set('from', range.from);
  if (range?.to) query.set('to', range.to);
  if (range) query.set('zone', range.zone);
  return query;
}

type UploadUrl = { assetId: string; uploadUrl: string };
export type MemoryUpload = { memoryId: number; assetId: string };
export type MemoryDraft = { title: string; description?: string; albumId: number };

function uploadMetadata(file: File) {
  const modified = new Date(file.lastModified);
  return {
    filename: file.name,
    contentType: mediaType(file),
    sizeBytes: file.size,
    fileModifiedAt: Number.isFinite(modified.getTime()) ? modified.toISOString() : undefined,
  };
}
type DownloadUrl = { downloadUrl: string; expiresAt: string };

export type AuthMode = { mode: 'local' | 'platform'; logoutUrl?: string };
let platformAuth = false;
type DeviceTransport = {
  request(path: string, init: RequestInit, filename?: string): Promise<Response>;
  logout(): void;
  download(url: string, name: string): Promise<void>;
};
let device: DeviceTransport | undefined;

export function setDeviceTransport(transport: DeviceTransport) {
  device = transport;
}

export function endDeviceSession() {
  device?.logout();
}
export function setPlatformAuth(enabled: boolean) {
  platformAuth = enabled;
}

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? import.meta.env.BASE_URL.replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly sessionInvalid = false,
  ) {
    super(message);
  }
}

export async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const response = await requestResponse(path, init, token);
  return response.status === 204 ? (undefined as T) : (response.json() as Promise<T>);
}

function csrfCookie() {
  const cookie = document.cookie.split('; ').find((part) => part.startsWith('XSRF-TOKEN='));
  return cookie && decodeURIComponent(cookie.slice('XSRF-TOKEN='.length));
}

async function requestResponse(path: string, init: RequestInit, token?: string) {
  const headers = new Headers(init.headers);
  if (token && !platformAuth) headers.set('Authorization', `Bearer ${token}`);
  if (
    !device &&
    platformAuth &&
    !['GET', 'HEAD', 'OPTIONS'].includes((init.method ?? 'GET').toUpperCase())
  ) {
    await addCsrfHeader(headers);
  }
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  // Feed refreshes must observe background preview completion rather than a browser-cached pending response.
  // Gugum's Workspace keeps its own per-session cache for navigation and stale-data handling.
  const response = device
    ? await device.request(path, { ...init, headers })
    : await fetch(`${apiBaseUrl}${path}`, { cache: 'no-store', ...init, headers });
  if (!response.ok) {
    const sessionInvalid =
      (platformAuth && response.status === 401) ||
      response.headers.get('X-Gugum-Session-Invalid') === 'true';
    const messages: Record<number, string> = {
      401: sessionInvalid
        ? 'Потрібно увійти до облікового запису.'
        : 'Не вдалося підтвердити цей запит. Спробуйте ще раз.',
      403: 'У вас немає дозволу на цю дію.',
      404: 'Запитуваний ресурс не знайдено.',
      409: 'Цю дію зараз неможливо виконати.',
      410: 'Термін відновлення цього спогаду вже минув.',
      503: 'Сховище медіа тимчасово недоступне.',
    };
    throw new ApiError(
      response.status,
      messages[response.status] ?? 'Не вдалося виконати запит. Спробуйте ще раз.',
      sessionInvalid,
    );
  }
  return response;
}

let csrfRequest: Promise<void> | undefined;
async function addCsrfHeader(headers: Headers) {
  await ensureCsrf();
  const csrf = csrfCookie();
  if (!csrf) throw new ApiError(403, 'Не вдалося підтвердити безпеку запиту.');
  headers.set('X-XSRF-TOKEN', csrf);
}

async function ensureCsrf() {
  if (csrfCookie()) return;
  if (!csrfRequest) {
    csrfRequest = (async () => {
      const response = await fetch(`${apiBaseUrl}/api/auth/csrf`, {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!response.ok)
        throw new ApiError(
          response.status,
          'Не вдалося підтвердити безпеку запиту.',
          response.status === 401,
        );
    })().finally(() => {
      csrfRequest = undefined;
    });
  }
  await csrfRequest;
}

async function download(path: string, body: unknown, token: string, filename: string) {
  if (device) {
    const result = await device.request(
      path,
      { method: 'POST', body: JSON.stringify(body) },
      filename,
    );
    if (!result.ok)
      throw new ApiError(result.status, 'Не вдалося завантажити архів.', result.status === 401);
    return;
  }
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (platformAuth) {
    await addCsrfHeader(headers);
  } else headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw new ApiError(
      response.status,
      'Не вдалося підготувати архів для завантаження.',
      (platformAuth && response.status === 401) ||
        response.headers.get('X-Gugum-Session-Invalid') === 'true',
    );
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

// A batch can outlive a sign-in in another tab. The server compares this
// precondition with the independently authenticated gateway identity.
export function uploadHeaders(session: Session): Record<string, string> {
  if (!platformAuth) return {};
  if (!session.subject) throw new ApiError(403, 'Не вдалося підтвердити обліковий запис.');
  return { 'X-Gugum-Upload-Subject': session.subject };
}

export const api = {
  saveFile(url: string, name: string) {
    if (device) return device.download(url, name);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  },
  authMode() {
    if (device) return Promise.resolve<AuthMode>({ mode: 'platform' });
    return request<AuthMode>('/api/auth/mode');
  },
  async currentUser() {
    const user = await request<Omit<Session, 'accessToken'>>('/api/auth/me');
    return { ...user, accessToken: '' };
  },
  login(email: string, password: string) {
    return request<Session>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },
  listUsers(token: string) {
    return request<User[]>('/api/users', {}, token);
  },
  listEligibleUsers(token: string, collectionId: number) {
    return request<EligibleUser[]>(`/api/collections/${collectionId}/eligible-users`, {}, token);
  },
  createMember(token: string, email: string, subject?: string) {
    return request<CreatedMember>(
      '/api/users',
      { method: 'POST', body: JSON.stringify({ email, subject }) },
      token,
    );
  },
  listCollections(token: string) {
    return request<Collection[]>('/api/collections', {}, token);
  },
  listAlbums(token: string, collectionId: number, signal?: AbortSignal) {
    return request<Album[]>(`/api/collections/${collectionId}/albums`, { signal }, token);
  },
  listAlbumSummaries(token: string, collectionId: number, page = 0, signal?: AbortSignal) {
    return request<AlbumSummaryPage>(
      `/api/collections/${collectionId}/albums/summaries?page=${page}&size=4`,
      { signal },
      token,
    );
  },
  createAlbum(session: Session, collectionId: number, name: string, description: string) {
    return request<Album>(
      `/api/collections/${collectionId}/albums`,
      {
        method: 'POST',
        headers: uploadHeaders(session),
        body: JSON.stringify({ name, description }),
      },
      session.accessToken,
    );
  },
  createCollection(token: string, name: string, description: string) {
    return request<Collection>(
      '/api/collections',
      { method: 'POST', body: JSON.stringify({ name, description }) },
      token,
    );
  },
  grantUserAccess(
    token: string,
    collectionId: number,
    identity: string,
    permission: CollectionAccess['permission'],
  ) {
    return request<CollectionAccess>(
      `/api/collections/${collectionId}/access/users`,
      {
        method: 'POST',
        body: JSON.stringify(
          platformAuth ? { subject: identity, permission } : { email: identity, permission },
        ),
      },
      token,
    );
  },
  grantRoleAccess(
    token: string,
    collectionId: number,
    role: 'OWNER' | 'MEMBER',
    permission: CollectionAccess['permission'],
  ) {
    return request<CollectionAccess>(
      `/api/collections/${collectionId}/access/roles`,
      {
        method: 'POST',
        body: JSON.stringify({ role, permission }),
      },
      token,
    );
  },
  revokeAccess(token: string, collectionId: number, grantId: number) {
    return request<void>(
      `/api/collections/${collectionId}/access/${grantId}`,
      { method: 'DELETE' },
      token,
    );
  },
  listMemories(token: string, collectionId: number) {
    return request<Memory[]>(`/api/collections/${collectionId}/memories`, {}, token);
  },
  getMemory(
    token: string,
    collectionId: number,
    memoryId: number,
    assetId?: string,
    signal?: AbortSignal,
  ) {
    const query = assetId ? `?assetId=${encodeURIComponent(assetId)}` : '';
    return request<Memory>(
      `/api/collections/${collectionId}/memories/${memoryId}${query}`,
      { signal },
      token,
    );
  },
  listLatestMemories(
    token: string,
    collectionId: number,
    albumId?: number,
    signal?: AbortSignal,
    range?: DateRange,
  ) {
    const query = feedQuery(albumId, range);
    return request<Memory[]>(
      `/api/collections/${collectionId}/memories/latest${query.size ? '?' + query : ''}`,
      { signal },
      token,
    );
  },
  listMemoryPreviews(
    token: string,
    collectionId: number,
    options: {
      personId?: string;
      range?: DateRange;
      albumId?: number;
      mediaType: 'ALL' | 'IMAGE' | 'VIDEO';
      cursor?: string | null;
      size?: number;
    },
    signal?: AbortSignal,
  ) {
    const query = feedQuery(options.albumId, options.range);
    query.set('mediaType', options.mediaType);
    query.set('size', String(options.size ?? 36));
    if (options.cursor) query.set('cursor', options.cursor);
    if (options.personId) query.set('personId', options.personId);
    return request<MemoryPreviewChunk>(
      `/api/collections/${collectionId}/memories/previews?${query}`,
      { signal },
      token,
    );
  },
  listAlbumMemorySelection(
    token: string,
    collectionId: number,
    albumId?: number,
    signal?: AbortSignal,
    range?: DateRange,
  ) {
    const query = feedQuery(albumId, range);
    return request<number[]>(
      `/api/collections/${collectionId}/memories/selection${query.size ? '?' + query : ''}`,
      { signal },
      token,
    );
  },
  listDeletedMemories(session: Session, collectionId: number, page: number, signal: AbortSignal) {
    return request<DeletedPage>(
      `/api/collections/${collectionId}/memories/deleted?page=${page}&size=24`,
      { signal, headers: uploadHeaders(session) },
      session.accessToken,
    );
  },
  listDeletedSelection(session: Session, collectionId: number, signal: AbortSignal) {
    return request<Pick<DeletedMemory, 'id' | 'deletedAt'>[]>(
      `/api/collections/${collectionId}/memories/deleted/selection`,
      { signal, headers: uploadHeaders(session) },
      session.accessToken,
    );
  },
  restoreMemory(
    session: Session,
    collectionId: number,
    memoryId: number,
    expectedDeletedAt: string,
    signal: AbortSignal,
  ) {
    return request<Memory>(
      `/api/collections/${collectionId}/memories/deleted/${memoryId}/restore?expectedDeletedAt=${encodeURIComponent(expectedDeletedAt)}`,
      { method: 'POST', signal, headers: uploadHeaders(session) },
      session.accessToken,
    );
  },
  permanentlyDeleteMemory(
    session: Session,
    collectionId: number,
    memoryId: number,
    expectedDeletedAt: string,
    signal: AbortSignal,
  ) {
    return request<void>(
      `/api/collections/${collectionId}/memories/deleted/${memoryId}?expectedDeletedAt=${encodeURIComponent(expectedDeletedAt)}`,
      { method: 'DELETE', signal, headers: uploadHeaders(session) },
      session.accessToken,
    );
  },
  createMemory(
    token: string,
    collectionId: number,
    title: string,
    description: string | undefined,
    albumId: number,
  ) {
    return request<Memory>(
      `/api/collections/${collectionId}/memories`,
      {
        method: 'POST',
        body: JSON.stringify({ title, description, albumId }),
      },
      token,
    );
  },
  updateMemory(
    token: string,
    collectionId: number,
    memoryId: number,
    title: string,
    description: string | undefined,
  ) {
    return request<Memory>(
      `/api/collections/${collectionId}/memories/${memoryId}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ title, description }),
      },
      token,
    );
  },
  updateAlbumMembership(
    token: string,
    collectionId: number,
    memoryId: number,
    targetAlbumId: number,
    operation: 'ADD' | 'MOVE' | 'REMOVE_FROM_ALBUM',
  ) {
    return request<Memory>(
      `/api/collections/${collectionId}/memories/${memoryId}/album-memberships`,
      {
        method: 'POST',
        body: JSON.stringify({ targetAlbumId, operation }),
      },
      token,
    );
  },
  deleteMemory(token: string, collectionId: number, memoryId: number) {
    return request<void>(
      `/api/collections/${collectionId}/memories/${memoryId}`,
      { method: 'DELETE' },
      token,
    );
  },
  downloadArchive(token: string, collectionId: number, memoryIds: number[]) {
    return download(
      `/api/collections/${collectionId}/memories/download-archive`,
      { memoryIds },
      token,
      'gugum-memories.zip',
    );
  },
  downloadUrl(token: string, collectionId: number, memoryId: number, assetId: string) {
    return request<DownloadUrl>(
      `/api/collections/${collectionId}/memories/${memoryId}/assets/${assetId}/download-url`,
      {},
      token,
    );
  },
  createMemoryUpload(session: Session, collectionId: number, draft: MemoryDraft, file: File) {
    return request<MemoryUpload>(
      `/api/collections/${collectionId}/memories/uploads`,
      {
        method: 'POST',
        headers: uploadHeaders(session),
        body: JSON.stringify({ ...draft, ...uploadMetadata(file) }),
      },
      session.accessToken,
    );
  },
  createUpload(token: string, collectionId: number, memoryId: number, file: File) {
    return request<UploadUrl>(
      `/api/collections/${collectionId}/memories/${memoryId}/assets`,
      {
        method: 'POST',
        body: JSON.stringify(uploadMetadata(file)),
      },
      token,
    );
  },
  async recheckUploadAccess(session: Session, collectionId: number): Promise<boolean> {
    if (!platformAuth || !session.subject) return false;
    const current = await api.currentUser();
    if (current.subject !== session.subject) return false;
    const collection = await request<Collection>(`/api/collections/${collectionId}`);
    if (collection.id !== collectionId || collection.canContribute !== true) return false;
    if (device) return true;
    // A concurrent tab may have replaced the cookie since the failed write.
    const csrf = await request<{ token: string }>('/api/auth/csrf');
    return !!csrf.token && csrf.token === csrfCookie();
  },
  async uploadFile(
    session: Session,
    collectionId: number,
    memoryId: number,
    assetId: string,
    file: File,
  ) {
    const response = await requestResponse(
      `/api/collections/${collectionId}/memories/${memoryId}/assets/${encodeURIComponent(assetId)}/upload`,
      {
        method: 'PUT',
        headers: { ...uploadHeaders(session), 'Content-Type': mediaType(file) },
        body: file,
      },
      session.accessToken,
    );
    if (response.status !== 204) throw new TypeError('Не вдалося підтвердити завантаження файлу.');
  },
  async completeUpload(session: Session, collectionId: number, memoryId: number, assetId: string) {
    const response = await requestResponse(
      `/api/collections/${collectionId}/memories/${memoryId}/assets/${assetId}/complete`,
      { method: 'POST', headers: uploadHeaders(session) },
      session.accessToken,
    );
    const asset: Asset | null = await response.json().catch(() => null);
    if (asset?.status !== 'READY' || asset.id !== assetId)
      throw new TypeError('Не вдалося підтвердити збереження файлу.');
    return asset;
  },
};
