import { api, ApiError, MemoryDraft, MemoryUpload, Session } from '../../api';

import { duplicateApi, Match } from './duplicates/duplicateApi';

export type UploadItem = {
  copy?: boolean;
  stale?: boolean;
  link?: Match;
  linked?: boolean;
  file: File;
  upload?: MemoryUpload;
  needsVerification?: boolean;
  complete?: boolean;
  skipped?: 'rejected' | 'expired' | 'duplicate';
};

export type UploadBatch = {
  items: UploadItem[];
  denial?: ApiError;
  origin?: { collectionId: number; subject?: string; accessToken: string };
};

function waitForRetry(signal: AbortSignal, ms: number) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener('abort', cancel, { once: true });
  });
}

function transient(error: unknown) {
  return (
    error instanceof TypeError ||
    (error instanceof ApiError &&
      !error.sessionInvalid &&
      [408, 429, 502, 503, 504].includes(error.status))
  );
}

function uploadError(stage: string, error: unknown) {
  if (error instanceof ApiError) {
    return new ApiError(
      error.status,
      `${stage} (HTTP ${error.status}). ${error.message}`,
      error.sessionInvalid,
    );
  }
  const reason =
    error instanceof TypeError
      ? 'Збій мережі. Перевірте з’єднання й продовжте завантаження.'
      : 'Не вдалося підтвердити запит.';
  return new ApiError(0, `${stage}. ${reason}`);
}

async function requireUploadAccess(session: Session, collectionId: number, denial: ApiError) {
  try {
    if (await api.recheckUploadAccess(session, collectionId)) return;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.sessionInvalid)) throw error;
  }
  throw denial;
}

async function checkBatchOwner(batch: UploadBatch, session: Session, collectionId: number) {
  const { subject, accessToken } = session;
  const denial =
    batch.denial ??
    new ApiError(403, 'Не вдалося підтвердити обліковий запис і доступ до колекції.');
  if (!accessToken && !subject) throw denial;
  if (!batch.origin) {
    batch.origin = { collectionId, subject, accessToken };
    return;
  }
  const original = batch.origin;
  if (
    collectionId !== original.collectionId ||
    subject !== original.subject ||
    accessToken !== original.accessToken
  )
    throw denial;
  // A different tab can change the platform cookie while the dialog stays open.
  if (!accessToken) {
    await requireUploadAccess(session, collectionId, denial);
    batch.denial = undefined;
  }
}

function uploadRequests(
  batch: UploadBatch,
  session: Session,
  collectionId: number,
  signal: AbortSignal,
) {
  let accessCheck: Promise<void> | undefined;
  let accessFailure: ApiError | undefined;
  async function confirmAccess(denial: ApiError) {
    batch.denial = denial;
    await waitForRetry(signal, 500);
    await requireUploadAccess(session, collectionId, denial);
    batch.denial = undefined;
    accessCheck = undefined;
  }

  // Both workers must wait for the same identity, permission and CSRF check.
  return async function request(
    stage: string,
    send: () => Promise<void>,
    verify?: () => Promise<boolean>,
  ) {
    let retriedDenial = false;
    for (let attempt = 0; ; attempt++) {
      if (accessFailure) throw accessFailure;
      if (batch.denial) await (accessCheck ??= confirmAccess(batch.denial));
      if (accessFailure) throw accessFailure;
      signal.throwIfAborted();
      try {
        await send();
        return;
      } catch (error) {
        const status = error instanceof ApiError ? error.status : undefined;
        if (error instanceof ApiError && (error.sessionInvalid || status === 401)) {
          accessFailure = uploadError(stage, error);
          throw accessFailure;
        }
        if (error instanceof ApiError && status === 403) {
          batch.denial = uploadError(stage, error);
          if (retriedDenial) {
            accessFailure = batch.denial;
            throw accessFailure;
          }
          retriedDenial = true;
          continue;
        }
        if (verify && (transient(error) || status === 409) && (await verify())) return;
        if (attempt >= 2 || retriedDenial || !transient(error)) throw uploadError(stage, error);
        await waitForRetry(signal, 500 * 2 ** attempt);
      }
    }
  };
}

async function verify(
  item: UploadItem,
  session: Session,
  collectionId: number,
  request: ReturnType<typeof uploadRequests>,
) {
  if (!item.upload) return false;
  const { memoryId, assetId } = item.upload;
  item.needsVerification = true;
  try {
    await request('Перевірка завантаження', async () => {
      await api.completeUpload(session, collectionId, memoryId, assetId);
    });
    return true;
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 409)) throw error;
    item.needsVerification = false;
    return false;
  }
}

// Never offer an ambiguous completed PUT as a new duplicate of itself.
export async function resolveUnconfirmed(
  batch: UploadBatch,
  session: Session,
  collectionId: number,
  signal: AbortSignal,
) {
  if (batch.origin) await checkBatchOwner(batch, session, collectionId);
  const request = uploadRequests(batch, session, collectionId, signal);
  for (const item of batch.items) {
    if (item.needsVerification && !item.complete) {
      try {
        if (await verify(item, session, collectionId, request)) item.complete = true;
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
        item.needsVerification = false;
        item.skipped = 'expired';
      }
    }
  }
}

export async function uploadBatch(
  batch: UploadBatch,
  session: Session,
  collectionId: number,
  draft: MemoryDraft,
  signal: AbortSignal,
  onProgress: (completed: number) => void,
) {
  signal.throwIfAborted();
  await checkBatchOwner(batch, session, collectionId);
  signal.throwIfAborted();
  const pending = batch.items.filter((item) => !item.complete && !item.skipped && !item.linked);
  let completed = batch.items.filter((item) => item.complete).length;
  let next = 0;
  let failed = false;
  const request = uploadRequests(batch, session, collectionId, signal);

  for (const item of pending) {
    const match = item.link;
    if (!match) continue;
    try {
      await request('Додавання до альбому', () =>
        duplicateApi.link({ session, collectionId, signal }, match, draft.albumId),
      );
      item.linked = true;
      item.link = undefined;
    } catch (error) {
      if (error instanceof ApiError && [404, 409].includes(error.status)) {
        item.link = undefined;
        item.stale = true;
        throw new ApiError(
          409,
          'Спогад або альбом змінився. Повторіть перевірку. Якщо альбом видалено, закрийте вікно й виберіть інший альбом.',
        );
      }
      throw error;
    }
  }

  async function send(item: UploadItem) {
    const { file } = item;
    if (!item.upload) {
      await request('Створення спогаду', async () => {
        item.upload = await api.createMemoryUpload(session, collectionId, draft, file);
      });
    }
    if (!item.upload) throw new Error('Не вдалося створити спогад.');
    const { memoryId, assetId } = item.upload;
    const check = () => verify(item, session, collectionId, request);
    if (!item.needsVerification || !(await check())) {
      await request(
        'Завантаження файлу',
        () => api.uploadFile(session, collectionId, memoryId, assetId, file),
        check,
      );
    }
    item.complete = true;
    onProgress(++completed);
  }

  async function worker() {
    while (!failed && next < pending.length && !signal.aborted) {
      const item = pending[next++];
      if (item.linked) continue;
      try {
        await send(item);
      } catch (error) {
        if (
          !item.needsVerification &&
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
            `Створення спогаду (HTTP ${error.status}). Завантаження тимчасово недоступне. Спробуйте ще раз за кілька хвилин.`,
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
    failures.find(({ reason }) => reason instanceof ApiError && reason.sessionInvalid) ??
    failures.find(({ reason }) => reason instanceof ApiError && reason.status === 403) ??
    failures[0];
  if (failure) throw failure.reason;
  const expired = batch.items
    .filter((item) => item.skipped === 'expired')
    .map((item) => item.file.name);
  const rejected = batch.items
    .filter((item) => item.skipped === 'rejected')
    .map((item) => item.file.name);
  return { expired, rejected, completed, linked: batch.items.filter((item) => item.linked).length };
}
