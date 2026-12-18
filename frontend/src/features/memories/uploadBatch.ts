import { api, ApiError, MemoryDraft, MemoryUpload } from '../../api';

type UploadItem = {
  file: File;
  upload?: MemoryUpload;
  uploaded?: boolean;
  complete?: boolean;
  skipped?: 'rejected' | 'expired';
};

export type UploadBatch = {
  items: UploadItem[];
};

export async function uploadBatch(
  batch: UploadBatch,
  token: string,
  collectionId: number,
  draft: MemoryDraft,
  signal: AbortSignal,
  onProgress: (completed: number) => void,
) {
  const pending = batch.items.filter((item) => !item.complete && !item.skipped);
  let completed = batch.items.filter((item) => item.complete).length;
  let next = 0;
  let failed = false;

  async function send(item: UploadItem) {
    const { file } = item;
    item.upload ??= await api.createMemoryUpload(token, collectionId, draft, file);
    const { memoryId, assetId } = item.upload;
    signal.throwIfAborted();
    if (!item.uploaded) {
      try {
        await api.uploadFile(token, collectionId, memoryId, assetId, file);
        item.uploaded = true;
      } catch (error) {
        // The original PUT may have committed before its response was lost.
        // Only the idempotent completion check can confirm that the asset is ready.
        if (!(error instanceof ApiError && error.status === 409)) throw error;
      }
    }
    signal.throwIfAborted();
    await api.completeUpload(token, collectionId, memoryId, assetId);
    item.complete = true;
    onProgress(++completed);
  }

  async function worker() {
    while (!failed && next < pending.length && !signal.aborted) {
      const item = pending[next++];
      try {
        await send(item);
      } catch (error) {
        if (
          !item.uploaded &&
          error instanceof ApiError &&
          [400, 409, 413, 415, 422].includes(error.status)
        ) {
          item.skipped = 'rejected';
          continue;
        }
        if (item.upload && error instanceof ApiError && error.status === 404) {
          item.skipped = 'expired';
          continue;
        }
        failed = true;
        if (!item.upload && error instanceof ApiError && [404, 405].includes(error.status)) {
          throw new ApiError(
            error.status,
            'Завантаження тимчасово недоступне. Спробуйте ще раз за кілька хвилин.',
          );
        }
        throw error;
      }
    }
  }

  // Leave one server upload slot for other family members. A retry must wait
  // for requests already in progress so those files cannot be submitted twice.
  const results = await Promise.allSettled([worker(), worker()]);
  const failures = results.filter((r) => r.status === 'rejected');
  const failure =
    failures.find(
      ({ reason }) =>
        reason instanceof ApiError && (reason.sessionInvalid || reason.status === 403),
    ) ?? failures[0];
  if (failure) throw failure.reason;
  const expired = batch.items
    .filter((item) => item.skipped === 'expired')
    .map((item) => item.file.name);
  const rejected = batch.items
    .filter((item) => item.skipped === 'rejected')
    .map((item) => item.file.name);
  return { expired, rejected, completed };
}
