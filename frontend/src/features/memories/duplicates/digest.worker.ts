import { digestFile } from './digest';

self.onmessage = async ({ data }: MessageEvent<File>) => {
  try {
    self.postMessage(await digestFile(data, (bytes) => self.postMessage(bytes)));
  } catch {
    self.postMessage(null);
  }
};
