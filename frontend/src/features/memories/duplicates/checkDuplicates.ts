import { ApiError } from '../../../api';
import { CheckContext, duplicateApi, Match } from './duplicateApi';
import { hashFiles } from './hashFiles';

export type Group = { indexes: number[]; matches: Match[] };
export type Review = { groups: Group[]; incomplete: boolean };
export function accessDenied(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.sessionInvalid || error.status === 401 || error.status === 403)
  );
}

function* batches<T>(values: T[]) {
  for (let i = 0; i < values.length; i += 100) yield values.slice(i, i + 100);
}

async function allPages<T>(
  context: CheckContext,
  values: T[],
  fetchPage: (
    context: CheckContext,
    values: T[],
    page: number,
  ) => Promise<{ matches: Match[]; hasMore: boolean }>,
) {
  const result: Match[] = [];
  for (const batch of batches(values)) {
    for (let page = 0; ; page++) {
      const { matches, hasMore } = await fetchPage(context, batch, page);
      result.push(...matches);
      if (!hasMore) break;
    }
  }
  return result;
}

export async function checkDuplicates(
  context: CheckContext,
  files: File[],
  progress: (percent: number) => void,
): Promise<Review> {
  const sizes = new Set<number>();
  const repeated = new Set<number>();
  for (const file of files) {
    if (sizes.has(file.size)) repeated.add(file.size);
    sizes.add(file.size);
  }
  const possible = new Set<number>();
  let incomplete = false;
  for (const batch of batches([...sizes])) {
    const response = await duplicateApi.candidates(context, batch);
    incomplete ||= response.incomplete;
    for (const size of response.sizes) possible.add(size);
  }
  const candidates = files
    .map((file, index) => ({ file, index }))
    .filter(({ file }) => possible.has(file.size) || repeated.has(file.size));
  const hashes = await hashFiles(
    candidates.map(({ file }) => file),
    context.signal,
    progress,
  );
  const grouped = new Map<string, Group>();
  const lookup = new Map<string, Group>();
  const fingerprints = [];
  for (const [position, { file, index }] of candidates.entries()) {
    const sha256 = hashes[position];
    const key = file.size + ':' + sha256;
    const previous = grouped.get(key);
    if (previous) {
      previous.indexes.push(index);
      continue;
    }
    const group: Group = { indexes: [index], matches: [] };
    grouped.set(key, group);
    if (possible.has(file.size)) {
      const id = String(index);
      lookup.set(id, group);
      fingerprints.push({ id, sizeBytes: file.size, sha256 });
    }
  }
  for (const match of await allPages(context, fingerprints, duplicateApi.matches)) {
    const group = lookup.get(match.id);
    if (group && !group.matches.some((m) => m.memoryId === match.memoryId))
      group.matches.push(match);
  }
  return {
    groups: [...grouped.values()].filter(
      (group) => group.matches.length || group.indexes.length > 1,
    ),
    incomplete,
  };
}

export function recheckDuplicates(context: CheckContext, assetIds: string[]) {
  return allPages(context, assetIds, duplicateApi.recheck);
}
