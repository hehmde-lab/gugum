import { setDeviceTransport } from '../api';

interface Channel {
  postMessage(message: string): void;
  onmessage: (event: MessageEvent<string>) => void;
}

let sequence = 0;
const pending = new Map<number, (reply: { result?: unknown; error?: string }) => void>();
let channel: Channel;

export function call<T>(operation: string, data?: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, ({ result, error }) => {
      if (error) reject(new Error(error));
      else resolve(result as T);
    });
    try {
      channel.postMessage(JSON.stringify({ id, operation, data }));
    } catch (error) {
      pending.delete(id);
      reject(error);
    }
  });
}

export function installMobile() {
  channel = (window as Window & { Lab?: Channel }).Lab!;
  if (!channel) throw new Error('Немає з’єднання із застосунком.');
  channel.onmessage = ({ data }) => {
    const reply = JSON.parse(data);
    pending.get(reply.id)?.(reply);
    pending.delete(reply.id);
  };
  setDeviceTransport({
    download: (url, name) => call<void>('download', { url, name }),
    logout: () => void call('logout'),
    async request(path, init, filename) {
      init.signal?.throwIfAborted();
      const headers = new Headers(init.headers);
      const file = init.body instanceof File ? init.body : undefined;
      const reply = await call<{ status: number; body?: string }>('request', {
        path: path.replace(/^\/api\//, '/'),
        method: init.method ?? 'GET',
        body: typeof init.body === 'string' ? init.body : undefined,
        file: file && { name: file.name, size: file.size, type: headers.get('Content-Type') },
        subject: headers.get('X-Gugum-Upload-Subject') ?? undefined,
        filename,
      });
      init.signal?.throwIfAborted();
      return new Response(reply.body ?? null, { status: reply.status });
    },
  });
}
