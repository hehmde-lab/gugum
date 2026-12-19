import type { Asset, Memory } from '../../api';

type MemoryDates = Pick<
  Memory,
  'createdAt' | 'capturedAt' | 'fileModifiedAt' | 'captureTimeUnzoned'
>;

export function creationDate(memory: MemoryDates & { assets?: Asset[] }, asset?: Asset) {
  // Feed dates belong to the memory. In the viewer another attachment may have its own date.
  const original = !asset || memory.assets?.length === 1 ? memory : undefined;
  const capture = asset?.capturedAt ? asset : original;
  return {
    date:
      capture?.capturedAt ?? asset?.fileModifiedAt ?? original?.fileModifiedAt ?? memory.createdAt,
    unzoned: Boolean(capture?.capturedAt && capture.captureTimeUnzoned),
  };
}
