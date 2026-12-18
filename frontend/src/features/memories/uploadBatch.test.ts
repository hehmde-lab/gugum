import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, ApiError, type Session } from '../../api';
import { uploadBatch, type UploadBatch } from './uploadBatch';

const session: Session = {
  accessToken: '',
  subject: 'a'.repeat(64),
  email: 'a@test.invalid',
  role: 'MEMBER',
};
const draft = { albumId: 0, title: 'Літо' };
const file = new File(['photo'], 'photo.jpg', { type: 'image/jpeg' });
const createBatch = (): UploadBatch => ({ items: [{ file }] });
const start = (batch = createBatch(), signal = new AbortController().signal) =>
  uploadBatch(batch, session, 7, draft, signal, vi.fn());
const denied = new ApiError(403, 'Немає доступу.');

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(api, 'createMemoryUpload').mockResolvedValue({ memoryId: 81, assetId: 'asset' });
  vi.spyOn(api, 'uploadFile').mockResolvedValue(undefined);
  vi.spyOn(api, 'completeUpload').mockResolvedValue({
    id: 'asset',
    status: 'READY',
    filename: file.name,
    sizeBytes: file.size,
    contentType: file.type,
    viewUrl: null,
    downloadUrl: null,
    previewUrl: null,
    previewStatus: 'PENDING',
    viewUrlExpiresAt: null,
    previewUrlExpiresAt: null,
  });
  vi.spyOn(api, 'recheckUploadAccess').mockResolvedValue(false);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('does not verify a definitive 204', async () => {
  expect(await start()).toMatchObject({ completed: 1 });
  expect(api.completeUpload).not.toHaveBeenCalled();
});

it.each([408, 429, 502, 503, 504])(
  'backs off and retries draft creation after %i',
  async (status) => {
    vi.mocked(api.createMemoryUpload).mockRejectedValueOnce(new ApiError(status, 'Помилка'));
    const result = start();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.createMemoryUpload).toHaveBeenCalledTimes(1);
    await vi.runAllTimersAsync();
    expect(await result).toMatchObject({ completed: 1 });
    expect(api.createMemoryUpload).toHaveBeenCalledTimes(2);
  },
);

it.each([new TypeError('network'), new ApiError(409, 'Конфлікт')])(
  'checks an ambiguous PUT before resending',
  async (error) => {
    vi.mocked(api.uploadFile).mockRejectedValueOnce(error);
    vi.mocked(api.completeUpload).mockRejectedValueOnce(new TypeError('network'));
    const result = start();
    await vi.runAllTimersAsync();
    expect(await result).toMatchObject({ completed: 1 });
    expect(api.completeUpload).toHaveBeenCalledTimes(2);
    expect(api.uploadFile).toHaveBeenCalledTimes(1);
  },
);

it('reuses the same IDs after verification says the upload is still pending', async () => {
  vi.mocked(api.uploadFile).mockRejectedValueOnce(new TypeError('network'));
  vi.mocked(api.completeUpload).mockRejectedValueOnce(new ApiError(409, 'Не готово'));
  const result = start();
  await vi.runAllTimersAsync();
  expect(await result).toMatchObject({ completed: 1 });
  expect(api.uploadFile).toHaveBeenCalledTimes(2);
  expect(api.uploadFile).toHaveBeenLastCalledWith(session, 7, 81, 'asset', file);
  expect(api.createMemoryUpload).toHaveBeenCalledTimes(1);
});

it('stops after bounded network retries and verifies before manual resume', async () => {
  const batch = createBatch();
  vi.mocked(api.uploadFile).mockRejectedValueOnce(new TypeError('network'));
  const check = vi.mocked(api.completeUpload).mockRejectedValue(new ApiError(503, 'Помилка'));
  const result = expect(start(batch)).rejects.toMatchObject({
    status: 503,
    message: expect.stringMatching(/Перевірка.*503/),
  });
  await vi.runAllTimersAsync();
  await result;
  expect(check).toHaveBeenCalledTimes(3);
  vi.mocked(api.recheckUploadAccess).mockResolvedValue(true);
  check.mockRestore();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ id: 'asset', status: 'READY' })),
  );
  expect(await start(batch)).toMatchObject({ completed: 1 });
  expect(api.recheckUploadAccess).toHaveBeenCalledWith(session, 7);
  expect(api.uploadFile).toHaveBeenCalledTimes(1);
});

it('shares the access check across concurrent workers and blocks manual resume until authorized', async () => {
  const batch = { items: [{ file }, { file }, { file }] };
  vi.mocked(api.uploadFile).mockRejectedValue(denied);
  for (let attempt = 1; attempt <= 2; attempt++) {
    const result = expect(start(batch)).rejects.toMatchObject({ status: 403 });
    await vi.runAllTimersAsync();
    await result;
    expect(api.recheckUploadAccess).toHaveBeenCalledTimes(attempt);
    expect(api.uploadFile).toHaveBeenCalledTimes(2);
    expect(api.createMemoryUpload).toHaveBeenCalledTimes(2);
  }
});

it('checks the original identity before dispatching after a pause, even if no denial was received', async () => {
  const batch = { items: [{ file }, { file }, { file }] };
  const controller = new AbortController();
  vi.mocked(api.uploadFile)
    .mockResolvedValueOnce(undefined)
    .mockImplementationOnce(async () => controller.abort());
  await start(batch, controller.signal);
  expect(api.uploadFile).toHaveBeenCalledTimes(2);
  await expect(start(batch)).rejects.toMatchObject({ status: 403 });
  expect(api.recheckUploadAccess).toHaveBeenCalledWith(session, 7);
  expect(api.createMemoryUpload).toHaveBeenCalledTimes(2);
  expect(api.uploadFile).toHaveBeenCalledTimes(2);
});

it.each([undefined, 'b'.repeat(64)])(
  'blocks manual retry with changed or missing subject %s',
  async (subject) => {
    const batch = createBatch();
    vi.mocked(api.createMemoryUpload).mockRejectedValueOnce(new ApiError(500, 'Помилка'));
    await expect(start(batch)).rejects.toMatchObject({ status: 500 });
    vi.mocked(api.recheckUploadAccess).mockResolvedValue(true);
    await expect(
      uploadBatch(batch, { ...session, subject }, 7, draft, new AbortController().signal, vi.fn()),
    ).rejects.toMatchObject({ status: 403 });
    expect(api.createMemoryUpload).toHaveBeenCalledTimes(1);
    expect(api.uploadFile).not.toHaveBeenCalled();
  },
);

it('allows a single delayed retry after access is confirmed', async () => {
  vi.mocked(api.uploadFile).mockRejectedValueOnce(denied);
  vi.mocked(api.recheckUploadAccess).mockResolvedValue(true);
  const result = start();
  await vi.advanceTimersByTimeAsync(0);
  expect(api.uploadFile).toHaveBeenCalledTimes(1);
  await vi.runAllTimersAsync();
  expect(await result).toMatchObject({ completed: 1 });
  expect(api.recheckUploadAccess).toHaveBeenCalledWith(session, 7);
  expect(api.uploadFile).toHaveBeenCalledTimes(2);
});

it('stops after a second denial despite a positive access check', async () => {
  vi.mocked(api.uploadFile).mockRejectedValue(denied);
  vi.mocked(api.recheckUploadAccess).mockResolvedValue(true);
  const result = expect(start()).rejects.toMatchObject({
    status: 403,
    message: expect.stringMatching(/403/),
  });
  await vi.runAllTimersAsync();
  await result;
  expect(api.recheckUploadAccess).toHaveBeenCalledTimes(1);
  expect(api.uploadFile).toHaveBeenCalledTimes(2);
});

it.each([false, new TypeError('network'), new ApiError(401, 'Сеанс', true)])(
  'fails closed when access cannot be confirmed',
  async (check) => {
    vi.mocked(api.uploadFile).mockRejectedValue(denied);
    if (check instanceof Error) vi.mocked(api.recheckUploadAccess).mockRejectedValue(check);
    const result = expect(start()).rejects.toMatchObject(
      check instanceof ApiError ? { status: 401, sessionInvalid: true } : { status: 403 },
    );
    await vi.runAllTimersAsync();
    await result;
    expect(api.uploadFile).toHaveBeenCalledTimes(1);
  },
);

it('cancels a pending backoff without creating another draft', async () => {
  const controller = new AbortController();
  vi.mocked(api.createMemoryUpload).mockRejectedValue(new TypeError('network'));
  const result = expect(start(createBatch(), controller.signal)).rejects.toMatchObject({
    name: 'AbortError',
  });
  await vi.advanceTimersByTimeAsync(0);
  controller.abort();
  await result;
  expect(api.createMemoryUpload).toHaveBeenCalledTimes(1);
});
