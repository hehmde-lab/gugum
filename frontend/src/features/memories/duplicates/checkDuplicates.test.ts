// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { checkDuplicates } from './checkDuplicates';
import { duplicateApi } from './duplicateApi';
import { digestFile } from './digest';
import * as hashing from './hashFiles';

afterEach(() => vi.restoreAllMocks());

it('hashes every byte in bounded chunks, including changes far from the header and tail', async () => {
  const step = 1024 * 1024;
  const data = new Uint8Array(3 * step);
  const progress = vi.fn();
  const original = await digestFile(new Blob([data]), progress);
  expect(progress.mock.calls).toEqual([[step], [2 * step], [3 * step]]);
  data[step + 500] = 1;
  expect(await digestFile(new Blob([data]), vi.fn())).not.toBe(original);
  expect(await digestFile(new Blob(['abc']), vi.fn())).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});

it('checks size candidates in batches, hashes local repeats too, and pages distinct matches', async () => {
  const context = {
    session: { email: 'user@example.test', accessToken: 'example', role: 'MEMBER' as const },
    collectionId: 3,
    signal: new AbortController().signal,
  };
  const files = Array.from(
    { length: 101 },
    (_, i) => new File([new Uint8Array(i + 1)], i + '.jpg'),
  );
  files.push(new File(['a'], 'renamed.jpg'), new File(['xx'], 'two.jpg'));
  const candidates = vi
    .spyOn(duplicateApi, 'candidates')
    .mockResolvedValueOnce({ sizes: [1], incomplete: true })
    .mockResolvedValueOnce({ sizes: [], incomplete: false });
  const hash = vi.spyOn(hashing, 'hashFiles').mockResolvedValue(['a', 'b', 'a', 'c']);
  const match = {
    id: '0',
    memoryId: 7,
    assetId: 'original',
    assetCount: 1,
    createdAt: '2020-01-01',
    capturedAt: null,
    captureTimeUnzoned: false,
    albumIds: [1],
    title: 'Літо',
    previewUrl: null,
  };
  const lookup = vi
    .spyOn(duplicateApi, 'matches')
    .mockResolvedValueOnce({ matches: [match], hasMore: true })
    .mockResolvedValueOnce({ matches: [{ ...match, memoryId: 8 }], hasMore: false });
  const result = await checkDuplicates(context, files, vi.fn());
  expect(candidates.mock.calls.map(([, sizes]) => sizes.length)).toEqual([100, 1]);
  expect(hash.mock.calls[0][0]).toHaveLength(4);
  expect(lookup).toHaveBeenLastCalledWith(context, [{ id: '0', sizeBytes: 1, sha256: 'a' }], 1);
  expect(result.incomplete).toBe(true);
  expect(result.groups).toEqual([
    { indexes: [0, 101], matches: [match, { ...match, memoryId: 8 }] },
  ]);
});
