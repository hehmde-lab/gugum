import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

export async function digestFile(file: Blob, progress: (bytes: number) => void) {
  const hash = sha256.create();
  const chunk = 1024 * 1024;
  for (let start = 0; start < file.size; start += chunk) {
    const end = Math.min(start + chunk, file.size);
    const bytes = new Uint8Array(await file.slice(start, end).arrayBuffer());
    if (bytes.length !== end - start) throw new Error('Не вдалося прочитати файл.');
    hash.update(bytes);
    progress(end);
  }
  return bytesToHex(hash.digest());
}
