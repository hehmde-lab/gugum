export type Session = {
  accessToken: string;
  email: string;
  role: 'OWNER' | 'MEMBER';
};

export type User = {
  id: number;
  email: string;
  role: 'OWNER' | 'MEMBER';
};

export type CollectionAccess = {
  id: number;
  userEmail: string | null;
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
export type Album = { id: number; name: string; description: string | null; createdByEmail: string; createdAt: string; };

export type Asset = {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  status: 'PENDING_UPLOAD' | 'READY';
  viewUrl: string | null;
  downloadUrl: string | null;
};

export type Memory = {
  id: number;
  albumId: number | null;
  title: string;
  description: string | null;
  createdByEmail: string;
  createdAt: string;
  assets: Asset[];
};

type UploadUrl = { assetId: string; uploadUrl: string };

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? '';

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  const response = await fetch(`${apiBaseUrl}${path}`, { ...init, headers });
  if (!response.ok) {
    const messages: Record<number, string> = {
      401: 'Потрібно увійти до облікового запису.',
      403: 'У вас немає дозволу на цю дію.',
      404: 'Запитуваний ресурс не знайдено.',
      409: 'Цю дію зараз неможливо виконати.',
      503: 'Сховище медіа тимчасово недоступне.',
    };
    throw new ApiError(response.status, messages[response.status] ?? 'Не вдалося виконати запит. Спробуйте ще раз.');
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export const api = {
  login(email: string, password: string) {
    return request<Session>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  },
  listUsers(token: string) {
    return request<User[]>('/api/users', {}, token);
  },
  listCollections(token: string) {
    return request<Collection[]>('/api/collections', {}, token);
  },
  listAlbums(token: string, collectionId: number) { return request<Album[]>(`/api/collections/${collectionId}/albums`, {}, token); },
  createAlbum(token: string, collectionId: number, name: string, description: string) { return request<Album>(`/api/collections/${collectionId}/albums`, { method: 'POST', body: JSON.stringify({ name, description }) }, token); },
  createCollection(token: string, name: string, description: string) {
    return request<Collection>('/api/collections', { method: 'POST', body: JSON.stringify({ name, description }) }, token);
  },
  grantUserAccess(token: string, collectionId: number, email: string, permission: CollectionAccess['permission']) {
    return request<CollectionAccess>(`/api/collections/${collectionId}/access/users`, {
      method: 'POST', body: JSON.stringify({ email, permission }),
    }, token);
  },
  grantRoleAccess(token: string, collectionId: number, role: 'OWNER' | 'MEMBER', permission: CollectionAccess['permission']) {
    return request<CollectionAccess>(`/api/collections/${collectionId}/access/roles`, {
      method: 'POST', body: JSON.stringify({ role, permission }),
    }, token);
  },
  revokeAccess(token: string, collectionId: number, grantId: number) {
    return request<void>(`/api/collections/${collectionId}/access/${grantId}`, { method: 'DELETE' }, token);
  },
  listMemories(token: string, collectionId: number) {
    return request<Memory[]>(`/api/collections/${collectionId}/memories`, {}, token);
  },
  createMemory(token: string, collectionId: number, title: string, description: string | undefined, albumId: number) {
    return request<Memory>(`/api/collections/${collectionId}/memories`, {
      method: 'POST', body: JSON.stringify({ title, description, albumId }),
    }, token);
  },
  updateMemory(token: string, collectionId: number, memoryId: number, title: string, description: string | undefined) {
    return request<Memory>(`/api/collections/${collectionId}/memories/${memoryId}`, {
      method: 'PATCH', body: JSON.stringify({ title, description }),
    }, token);
  },
  deleteMemory(token: string, collectionId: number, memoryId: number) {
    return request<void>(`/api/collections/${collectionId}/memories/${memoryId}`, { method: 'DELETE' }, token);
  },
  createUpload(token: string, collectionId: number, memoryId: number, file: File) {
    return request<UploadUrl>(`/api/collections/${collectionId}/memories/${memoryId}/assets`, {
      method: 'POST', body: JSON.stringify({ filename: file.name, contentType: file.type, sizeBytes: file.size }),
    }, token);
  },
  async uploadFile(uploadUrl: string, file: File) {
    const response = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
    if (!response.ok) throw new Error('Не вдалося завантажити медіафайл. Спробуйте ще раз.');
  },
  completeUpload(token: string, collectionId: number, memoryId: number, assetId: string) {
    return request(`/api/collections/${collectionId}/memories/${memoryId}/assets/${assetId}/complete`, { method: 'POST' }, token);
  },
};
