export type Session = {
  accessToken: string;
  email: string;
  role: 'OWNER' | 'MEMBER';
};

export type Asset = {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  status: 'PENDING_UPLOAD' | 'READY';
  downloadUrl: string | null;
};

export type Memory = {
  id: number;
  title: string;
  description: string;
  createdByEmail: string;
  createdAt: string;
  assets: Asset[];
};

type UploadUrl = {
  assetId: string;
  uploadUrl: string;
};

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? '';

async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${apiBaseUrl}${path}`, { ...init, headers });
  if (!response.ok) {
    await response.json().catch(() => null);
    const messages: Record<number, string> = {
      401: 'Потрібно увійти до облікового запису.',
      403: 'У вас немає дозволу на цю дію.',
      404: 'Запитуваний ресурс не знайдено.',
      409: 'Цю дію зараз неможливо виконати.',
      503: 'Сховище медіа тимчасово недоступне.',
    };
    throw new Error(messages[response.status] ?? 'Не вдалося виконати запит. Спробуйте ще раз.');
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export const api = {
  login(email: string, password: string) {
    return request<Session>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  listMemories(token: string) {
    return request<Memory[]>('/api/memories', {}, token);
  },

  createMemory(token: string, title: string, description: string) {
    return request<Memory>('/api/memories', {
      method: 'POST',
      body: JSON.stringify({ title, description }),
    }, token);
  },

  createUpload(token: string, memoryId: number, file: File) {
    return request<UploadUrl>(`/api/memories/${memoryId}/assets`, {
      method: 'POST',
      body: JSON.stringify({
        filename: file.name,
        contentType: file.type,
        sizeBytes: file.size,
      }),
    }, token);
  },

  async uploadFile(uploadUrl: string, file: File) {
    const response = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': file.type },
      body: file,
    });
    if (!response.ok) {
      throw new Error('Не вдалося завантажити медіафайл. Спробуйте ще раз.');
    }
  },

  completeUpload(token: string, memoryId: number, assetId: string) {
    return request(`/api/memories/${memoryId}/assets/${assetId}/complete`, { method: 'POST' }, token);
  },
};
