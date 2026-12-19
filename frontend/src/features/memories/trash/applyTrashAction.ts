import { api, ApiError, Session } from '../../../api';
import { isAccessFailure } from '../useBrowseCache';

const concurrency = 4;
// Keep the wire timestamp intact. A JS Date loses the microseconds that distinguish trash entries.
export type TrashEntry = [id: number, deletedAt: string];

export async function applyTrashAction(
  action: 'restore' | 'purge',
  session: Session,
  collectionId: number,
  entries: TrashEntry[],
  signal: AbortSignal,
  onProgress: (count: number) => void,
) {
  const completed = new Set<number>();
  const unavailable = new Set<number>();
  const counts = new Map<number, number>();
  let error: string | undefined;
  for (let offset = 0; offset < entries.length; offset += concurrency) {
    signal.throwIfAborted();
    const batch = entries.slice(offset, offset + concurrency);
    const results = await Promise.allSettled(
      batch.map(async ([id, deletedAt]) => {
        if (action === 'restore')
          return api.restoreMemory(session, collectionId, id, deletedAt, signal);
        await api.permanentlyDeleteMemory(session, collectionId, id, deletedAt, signal);
      }),
    );
    signal.throwIfAborted();
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        if (isAccessFailure(result.reason)) throw result.reason;
        if (result.reason instanceof ApiError && [404, 409, 410].includes(result.reason.status))
          unavailable.add(batch[index][0]);
        if (result.reason instanceof ApiError && result.reason.status === 409)
          error =
            'Спогад перемістили у видалені повторно. Перегляньте його й за потреби виберіть знову.';
        error ??=
          result.reason instanceof ApiError
            ? result.reason.message
            : 'Перевірте з’єднання та спробуйте ще раз.';
        return;
      }
      completed.add(batch[index][0]);
      for (const album of result.value?.albumIds ?? [])
        counts.set(album, (counts.get(album) ?? 0) + 1);
    });
    if (error) break;
    onProgress(completed.size);
  }
  return { completed, unavailable, counts, error };
}
