import type { UploadBatch, UploadItem } from '../uploadBatch';
import type { Group, Review } from './checkDuplicates';
import type { Match } from './duplicateApi';

export type PendingReview = Review & { batch: UploadBatch; items: UploadItem[] };
export type Choice = { action: 'skip' | 'link' | 'copy'; match?: Match };
export type Plan = {
  uploads: number;
  links: number;
  skips: number;
  savedBytes: number;
  apply: () => void;
};

export function canLink(match: Match | undefined, album: number | 'NEW') {
  return match && album !== 0 && (album === 'NEW' || !match.albumIds.includes(album));
}

export function plan({ items, groups }: PendingReview, choices: Choice[]): Plan {
  let skips = 0,
    savedBytes = 0;
  const links = new Map<UploadItem, Match>();
  const copies = new Set<UploadItem>();
  const skipped = new Set<UploadItem>();
  const linkedIds = new Set<number>();
  for (const [position, group] of groups.entries()) {
    const choice = choices[position];
    const indices = group.indexes;
    if (choice.action === 'copy') {
      for (const idx of indices) copies.add(items[idx]);
      continue;
    }
    // A local-only group always uploads its first file.
    for (const i of group.matches.length ? indices : indices.slice(1)) {
      const item = items[i];
      savedBytes += item.file.size;
      if (choice.action === 'link' && choice.match && !linkedIds.has(choice.match.memoryId)) {
        links.set(item, choice.match);
        linkedIds.add(choice.match.memoryId);
      } else {
        skipped.add(item);
        skips++;
      }
    }
  }
  return {
    uploads: items.length - links.size - skips,
    links: links.size,
    skips,
    savedBytes,
    apply() {
      for (const [item, match] of links) item.link = match;
      for (const item of copies) item.copy = true;
      for (const item of skipped) item.skipped = 'duplicate';
    },
  };
}

export function defaultChoice(group: Group, album: number | 'NEW'): Choice {
  const match =
    group.matches.find((m) => typeof album === 'number' && m.albumIds.includes(album)) ??
    group.matches[0];
  return { action: 'skip', match };
}
