import { expect, it } from 'vitest';
import { folderPath, readDroppedMedia } from './droppedMedia';

function photo(file: File) {
  return { isFile: true, file: (resolve: FileCallback) => resolve(file) };
}

function directory(name: string, ...batches: object[][]) {
  return {
    name,
    isDirectory: true,
    createReader() {
      let index = 0;
      return {
        readEntries(resolve: (entries: object[]) => void) {
          resolve(batches[index++] ?? []);
        },
      };
    },
  };
}

it('captures all roots during drop and reads every batch, including nested folders', async () => {
  const first = new File(['a'], '1.jpg', { type: 'image/jpeg' });
  const nested = new File(['b'], '1.jpg', { type: 'image/jpeg' });
  const second = new File(['c'], '1.jpg', { type: 'image/jpeg' });
  const folders = [
    directory('A', [photo(first)], [directory('Empty'), directory('Trip', [photo(nested)])]),
    directory('B', [photo(second)]),
  ];
  let active = true;
  const items = folders.map((folder) => ({
    kind: 'file',
    webkitGetAsEntry() {
      if (!active) throw new Error('Drop event has ended');
      return folder;
    },
  }));
  const pending = readDroppedMedia({ items } as unknown as DataTransfer);
  active = false;
  const files = await pending;
  expect(files.map(folderPath)).toEqual(['A/1.jpg', 'A/Trip/1.jpg', 'B/1.jpg']);
  expect(files.map((file) => file.name)).toEqual(['1.jpg', '1.jpg', '1.jpg']);
  expect(files[1]).toBe(nested);
});

it('supports ordinary file drops without directory entries and ignores text items', async () => {
  const file = new File(['a'], '1.jpg');
  const items = [{ kind: 'string' }, { kind: 'file', getAsFile: () => file }];
  const files = await readDroppedMedia({ items } as unknown as DataTransfer);
  expect(files).toHaveLength(1);
  expect(files[0]).toBe(file);
  expect(folderPath(file)).toBe('');
});

it('rejects the drop if a nested file cannot be read', async () => {
  const failure = new DOMException('Unreadable file');
  const unreadable = {
    isFile: true,
    file: (_resolve: FileCallback, reject: ErrorCallback) => reject(failure),
  };
  const items = [{ kind: 'file', webkitGetAsEntry: () => directory('A', [unreadable]) }];
  await expect(readDroppedMedia({ items } as unknown as DataTransfer)).rejects.toBe(failure);
});
