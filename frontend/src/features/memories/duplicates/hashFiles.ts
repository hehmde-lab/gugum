// Read one file at a time, sharing one worker across the entire selection.
export async function hashFiles(
  files: File[],
  signal: AbortSignal,
  onProgress: (percent: number) => void,
) {
  signal.throwIfAborted();
  if (!files.length) return [];
  const worker = new Worker(new URL('./digest.worker.ts', import.meta.url), { type: 'module' });
  const total = files.reduce((n, file) => n + file.size, 0);
  let complete = 0;
  const hashes: string[] = [];
  try {
    for (const file of files) {
      signal.throwIfAborted();
      const digest = await new Promise<string>((resolve, reject) => {
        const abort = () => reject(signal.reason);
        function finish(digest?: string) {
          signal.removeEventListener('abort', abort);
          if (digest) resolve(digest);
          else reject(new Error('Не вдалося перевірити файл.'));
        }
        worker.onerror = worker.onmessageerror = () => finish();
        worker.onmessage = ({ data }: MessageEvent<unknown>) => {
          if (typeof data === 'number') onProgress(Math.floor(((complete + data) * 100) / total));
          else finish(typeof data === 'string' && /^[a-f0-9]{64}$/.test(data) ? data : undefined);
        };
        worker.postMessage(file);
        signal.addEventListener('abort', abort, { once: true });
      });
      hashes.push(digest);
      complete += file.size;
    }
    return hashes;
  } finally {
    worker.terminate();
  }
}
