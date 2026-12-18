import { mediaType } from './shared/mediaType';

export type Session = {
  accessToken: string;
  email: string;
  subject?: string;
  role: 'OWNER' | 'MEMBER';
};

export type User = {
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

type UploadUrl = { assetId: string; uploadUrl: string };
export type MemoryUpload = { memoryId: number; assetId: string };
export type MemoryDraft = { title: string; description?: string; albumId: number };

function uploadMetadata(file: File) {
  return { filename: file.name, contentType: mediaType(file), sizeBytes: file.size };
}
type DownloadUrl = { downloadUrl: string; expiresAt: string };

export type AuthMode = { mode: 'local' | 'platform'; logoutUrl?: string };
let platformAuth = false;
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
  const headers = new Headers(init.headers);
  if (token && !platformAuth) headers.set('Authorization', `Bearer ${token}`);
  if (platformAuth && !['GET', 'HEAD', 'OPTIONS'].includes((init.method ?? 'GET').toUpperCase())) {
    await ensureCsrf();
    const cookie = document.cookie.split('; ').find((part) => part.startsWith('XSRF-TOKEN='));
    if (!cookie) throw new Error('Не вдалося підтвердити безпеку запиту.');
    headers.set('X-XSRF-TOKEN', decodeURIComponent(cookie.slice('XSRF-TOKEN='.length)));
  }
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  // Feed refreshes must observe background preview completion rather than a browser-cached pending response.
  // Gugum's Workspace keeps its own per-session cache for navigation and stale-data handling.
  const response = await fetch(`${apiBaseUrl}${path}`, { cache: 'no-store', ...init, headers });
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
  return response.status === 204 ? (undefined as T) : (response.json() as Promise<T>);
}

let csrfRequest: Promise<void> | undefined;
async function ensureCsrf() {
  if (document.cookie.split('; ').some((part) => part.startsWith('XSRF-TOKEN='))) return;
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
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (platformAuth) {
    await ensureCsrf();
    const cookie = document.cookie.split('; ').find((part) => part.startsWith('XSRF-TOKEN='));
    if (!cookie) throw new Error('Не вдалося підтвердити безпеку запиту.');
    headers.set('X-XSRF-TOKEN', decodeURIComponent(cookie.slice('XSRF-TOKEN='.length)));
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

export const api = {
  authMode() {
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
  createAlbum(token: string, collectionId: number, name: string, description: string) {
    return request<Album>(
      `/api/collections/${collectionId}/albums`,
      { method: 'POST', body: JSON.stringify({ name, description }) },
      token,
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
  listLatestMemories(token: string, collectionId: number, albumId?: number, signal?: AbortSignal) {
    const query = albumId === undefined ? '' : `?albumId=${encodeURIComponent(albumId)}`;
    return request<Memory[]>(
      `/api/collections/${collectionId}/memories/latest${query}`,
      { signal },
      token,
    );
  },
  listMemoryPreviews(
    token: string,
    collectionId: number,
    options: {
      personId?: string;
      albumId?: number;
      mediaType: 'ALL' | 'IMAGE' | 'VIDEO';
      cursor?: string | null;
      size?: number;
    },
    signal?: AbortSignal,
  ) {
    const query = new URLSearchParams({
      mediaType: options.mediaType,
      size: String(options.size ?? 36),
    });
    if (options.albumId !== undefined) query.set('albumId', String(options.albumId));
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
  ) {
    const query = albumId === undefined ? '' : `?albumId=${encodeURIComponent(albumId)}`;
    return request<number[]>(
      `/api/collections/${collectionId}/memories/selection${query}`,
      { signal },
      token,
    );
  },
  listDeletedMemories(token: string, collectionId: number) {
    return request<DeletedMemory[]>(`/api/collections/${collectionId}/memories/deleted`, {}, token);
  },
  restoreMemory(token: string, collectionId: number, memoryId: number) {
    return request<Memory>(
      `/api/collections/${collectionId}/memories/deleted/${memoryId}/restore`,
      { method: 'POST' },
      token,
    );
  },
  permanentlyDeleteMemory(token: string, collectionId: number, memoryId: number) {
    return request<void>(
      `/api/collections/${collectionId}/memories/deleted/${memoryId}`,
      { method: 'DELETE' },
      token,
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
  createMemoryUpload(token: string, collectionId: number, draft: MemoryDraft, file: File) {
    return request<MemoryUpload>(
      `/api/collections/${collectionId}/memories/uploads`,
      { method: 'POST', body: JSON.stringify({ ...draft, ...uploadMetadata(file) }) },
      token,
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
  uploadFile(token: string, collectionId: number, memoryId: number, assetId: string, file: File) {
    return request<void>(
      `/api/collections/${collectionId}/memories/${memoryId}/assets/${encodeURIComponent(assetId)}/upload`,
      {
        method: 'PUT',
        headers: { 'Content-Type': mediaType(file) },
        body: file,
      },
      token,
    );
  },
  completeUpload(token: string, collectionId: number, memoryId: number, assetId: string) {
    return request(
      `/api/collections/${collectionId}/memories/${memoryId}/assets/${assetId}/complete`,
      { method: 'POST' },
      token,
    );
  },
};
