import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { UploadDialog } from './UploadDialog';
import { api, ApiError } from '../../api';
import { duplicateApi, Match } from './duplicates/duplicateApi';
import * as hashing from './duplicates/hashFiles';
import * as droppedMedia from './droppedMedia';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openDialog(album: number | 'NEW' = 8) {
  let nextId = 1;
  vi.spyOn(duplicateApi, 'candidates').mockResolvedValue({ sizes: [], incomplete: false });
  vi.spyOn(duplicateApi, 'recheck').mockResolvedValue({ matches: [], hasMore: false });
  vi.spyOn(hashing, 'hashFiles').mockImplementation(async (files) =>
    files.map((_, i) => i.toString(16).padStart(64, '0')),
  );
  const request = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/memories')) return Response.json({ id: nextId++ });
    if (url.endsWith('/albums')) return Response.json({ id: 9 });
    if (url.endsWith('/memories/uploads'))
      return Response.json({ memoryId: nextId++, assetId: 'asset' }, { status: 201 });
    if (init.method === 'PUT') return new Response(null, { status: 204 });
    if (url.endsWith('/complete')) return Response.json({ id: 'asset', status: 'READY' });
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal('fetch', request);
  const user = userEvent.setup({ applyAccept: false });
  const metadata = {
    createdByEmail: 'family@example.org',
    createdAt: '2026-04-01',
    description: null,
  };
  const props = {
    session: { email: metadata.createdByEmail, role: 'MEMBER' as const, accessToken: 'local' },
    selected: {
      ...metadata,
      id: 7,
      name: 'Подорож',
      global: false,
      canManage: false,
      canContribute: true,
      accessList: [],
    },
    albums: [{ ...metadata, id: 8, name: 'Пляж', noAlbum: false }],
    memoryAlbumChoice: album,
    setMemoryAlbumChoice: vi.fn(),
    showSavedMemories: vi.fn(),
    loadAlbums: vi.fn(),
    loadMemories: vi.fn(),
    revalidateVisibleData: vi.fn(),
    setActiveDialog: vi.fn(),
    closeDialog: vi.fn(),
    saving: false,
    setSaving: vi.fn(),
    setError: vi.fn(),
    handleRequestError: vi.fn(),
  };
  const { rerender } = render(<UploadDialog {...props} activeDialog="MEMORY" />);
  await user.type(screen.getByLabelText('Назва спогаду'), 'Море');
  if (album === 'NEW') await user.type(screen.getByLabelText('Назва нового альбому'), 'Літо');
  const folder = screen.getByLabelText('Обрати папку');
  const files = screen.getByLabelText('Обрати файли');
  const picker = screen.getByRole('group', { name: 'Фото й відео' });
  return { user, request, folder, files, picker, props, rerender };
}

function photoIn(folder: string) {
  const file = new File(['photo'], '1.jpg', { type: 'image/jpeg', lastModified: 123 });
  Object.defineProperty(file, 'webkitRelativePath', { value: `${folder}/1.jpg` });
  return file;
}

it('limits phone uploads to existing albums even with a stale new-album choice', async () => {
  const { props, rerender } = await openDialog();
  rerender(
    <UploadDialog
      {...props}
      activeDialog="MEMORY"
      selected={{ ...props.selected, phone: true }}
      memoryAlbumChoice="NEW"
    />,
  );
  expect(screen.queryByRole('option', { name: 'Створити новий альбом' })).toBeNull();
  expect(screen.queryByLabelText('Назва нового альбому')).toBeNull();
  expect(screen.getByRole('option', { name: 'Пляж' })).toBeTruthy();
});

it('resumes only unconfirmed work after a partial batch and waits for in-flight uploads', async () => {
  const { user, request, files, props } = await openDialog('NEW');
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const put = vi
    .spyOn(api, 'uploadFile')
    .mockRejectedValueOnce(new ApiError(500, 'Тимчасова помилка'))
    .mockReturnValueOnce(pending);
  await user.upload(files, [photoIn('A'), photoIn('B'), photoIn('C')]);
  await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
  expect(props.setSaving).not.toHaveBeenCalledWith(false);
  expect(put).toHaveBeenCalledTimes(2);
  await act(async () => finish());
  expect(props.showSavedMemories).toHaveBeenCalledWith(9);
  await user.click(await screen.findByRole('button', { name: 'Продовжити завантаження' }));
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
  expect(request.mock.calls.filter(([url]) => url.endsWith('/albums'))).toHaveLength(1);
  expect(request.mock.calls.filter(([url]) => url.endsWith('/memories/uploads'))).toHaveLength(3);
  expect(
    request.mock.calls.some(([url]) => url.endsWith('/memories') || url.endsWith('/assets')),
  ).toBe(false);
  expect(put.mock.calls.map(([, , id]) => id)).toEqual([1, 2, 1, 3]);
});

it('retries only completion after a lost acknowledgement, even when refreshing albums fails', async () => {
  const { user, request, files, props } = await openDialog();
  request.mockImplementationOnce(async () =>
    Response.json({ memoryId: 1, assetId: 'asset' }, { status: 201 }),
  );
  request.mockRejectedValueOnce(new TypeError('fetch'));
  const complete = vi
    .spyOn(api, 'completeUpload')
    .mockRejectedValueOnce(new ApiError(500, 'Помилка'));
  props.loadAlbums.mockRejectedValue(new ApiError(503, 'Тимчасова помилка'));
  await user.upload(files, photoIn('A'));
  await user.click(screen.getByRole('button', { name: 'Зберегти спогад' }));
  await user.click(await screen.findByRole('button', { name: 'Продовжити завантаження' }));
  await waitFor(() => expect(props.setActiveDialog).toHaveBeenCalledWith(undefined));
  expect(complete).toHaveBeenCalledTimes(2);
  expect(request.mock.calls.filter(([url]) => url.endsWith('/memories/uploads'))).toHaveLength(1);
  expect(request.mock.calls.filter(([, init]) => init.method === 'PUT')).toHaveLength(1);
  expect(props.revalidateVisibleData).toHaveBeenCalledWith(7);
});

it('pauses dispatch, waits for in-flight files and continues the same batch', async () => {
  const { user, files, props, rerender } = await openDialog();
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const put = vi.spyOn(api, 'uploadFile').mockReturnValueOnce(pending).mockReturnValueOnce(pending);
  await user.upload(files, [photoIn('A'), photoIn('B'), photoIn('C')]);
  await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
  rerender(<UploadDialog {...props} activeDialog="MEMORY" saving />);
  await user.click(screen.getByRole('button', { name: 'Призупинити' }));
  await act(async () => finish());
  expect(put).toHaveBeenCalledTimes(2);
  expect(props.setActiveDialog).not.toHaveBeenCalled();
  rerender(<UploadDialog {...props} activeDialog="MEMORY" />);
  expect(screen.getByText(/Призупинено/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Продовжити завантаження' }));
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
  expect(put.mock.calls.map(([, , id]) => id)).toEqual([1, 2, 3]);
});

it('expires the session when an in-flight request returns 401 after a pause', async () => {
  const { user, files, props, rerender } = await openDialog();
  let fail!: (error: ApiError) => void;
  const pending = new Promise<void>((_, reject) => {
    fail = reject;
  });
  vi.spyOn(api, 'uploadFile').mockReturnValueOnce(pending);
  await user.upload(files, photoIn('A'));
  await user.click(screen.getByRole('button', { name: 'Зберегти спогад' }));
  rerender(<UploadDialog {...props} activeDialog="MEMORY" saving />);
  await user.click(screen.getByRole('button', { name: 'Призупинити' }));
  await act(async () => fail(new ApiError(401, 'Сеанс завершився.', true)));
  expect(props.handleRequestError).toHaveBeenCalledWith(
    expect.objectContaining({ status: 401, sessionInvalid: true }),
    expect.any(String),
  );
  expect(props.loadMemories).not.toHaveBeenCalled();
});

it('reuses a saved album on text-only retry', async () => {
  const { user, request, props } = await openDialog('NEW');
  vi.spyOn(api, 'createMemory').mockRejectedValueOnce(new ApiError(503, 'Помилка'));
  const submit = screen.getByRole('button', { name: 'Зберегти спогад' });
  await user.click(submit);
  await waitFor(() => expect(props.handleRequestError).toHaveBeenCalled());
  await user.click(submit);
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
  expect(request.mock.calls.filter(([url]) => url.endsWith('/albums'))).toHaveLength(1);
});

it('reports rejected media by filename while completing valid files', async () => {
  const { user, files, props } = await openDialog();
  const put = vi.spyOn(api, 'uploadFile').mockRejectedValueOnce(new ApiError(413, 'Розмір'));
  await user.upload(files, [
    new File(['a'], 'big.mp4', { type: 'video/mp4' }),
    photoIn('B'),
    photoIn('C'),
  ]);
  await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
  expect(put).toHaveBeenCalledTimes(3);
  expect(props.showSavedMemories).toHaveBeenCalledWith(8);
  expect(screen.getByRole('alert').textContent).toContain('big.mp4');
  expect(screen.queryByRole('button', { name: 'Продовжити завантаження' })).toBeNull();
});

it.each([404, 405])(
  'allows retry on %i without falling back to separate memory creation',
  async (status) => {
    const { user, request, files, props } = await openDialog();
    request.mockResolvedValueOnce(new Response(null, { status }));
    await user.upload(files, photoIn('A'));
    await user.click(screen.getByRole('button', { name: 'Зберегти спогад' }));
    await waitFor(() => expect(props.handleRequestError).toHaveBeenCalled());
    expect(request.mock.calls.map(([url]) => url)).toEqual(['/api/collections/7/memories/uploads']);
    expect(props.handleRequestError.mock.calls[0][0].message).toMatch(/тимчасово/);
    await user.click(screen.getByRole('button', { name: 'Продовжити завантаження' }));
    await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
    expect(request.mock.calls.filter(([, init]) => init.method === 'PUT')).toHaveLength(1);
  },
);

it.each([400, 409])('skips rejected metadata (%i) and uploads the rest', async (status) => {
  const { user, request, files, props } = await openDialog();
  request.mockResolvedValueOnce(new Response(null, { status }));
  await user.upload(files, [
    new File(['a'], 'bad.jpg', { type: 'image/jpeg' }),
    photoIn('B'),
    photoIn('C'),
  ]);
  await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
  expect(screen.getByRole('alert').textContent).toContain('bad.jpg');
  expect(request.mock.calls.filter(([url]) => url.endsWith('/memories/uploads'))).toHaveLength(3);
  expect(request.mock.calls.filter(([, init]) => init.method === 'PUT')).toHaveLength(2);
});

it.each(['uploadFile', 'completeUpload'] as const)(
  'asks to reselect an expired file at %s without recreating its memory',
  async (method) => {
    const { user, request, files } = await openDialog();
    if (method === 'completeUpload')
      vi.spyOn(api, 'uploadFile').mockRejectedValueOnce(new ApiError(409, 'Конфлікт'));
    vi.spyOn(api, method).mockRejectedValueOnce(new ApiError(404, 'Немає'));
    await user.upload(files, photoIn('A'));
    await user.click(screen.getByRole('button', { name: 'Зберегти спогад' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Закрийте.*виберіть.*1.jpg/);
    expect(screen.queryByRole('button', { name: 'Продовжити завантаження' })).toBeNull();
    expect(request.mock.calls.filter(([url]) => url.endsWith('/memories/uploads'))).toHaveLength(1);
  },
);

it('rejects empty loose files before creating any part of a batch', async () => {
  const { user, request, files, props } = await openDialog('NEW');
  await user.upload(files, [photoIn('A'), new File([], 'empty.jpg', { type: 'image/jpeg' })]);
  await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
  expect(request).not.toHaveBeenCalled();
  expect(props.setError).toHaveBeenCalledWith(expect.stringContaining('empty.jpg'));
});

it('excludes system metadata before duplicate checks and uploads while keeping other dotfiles', async () => {
  const { user, request, files, props } = await openDialog();
  const photo = new File(['photo'], '.portrait.jpg', { type: 'image/jpeg' });
  await user.upload(files, [
    new File(['metadata'], '._portrait.jpg', { type: 'image/jpeg' }),
    new File(['metadata'], '.DS_Store'),
    new File(['metadata'], 'Thumbs.db'),
    new File(['metadata'], 'desktop.ini'),
    photo,
  ]);
  expect(screen.getByText('Вибрано файлів: 1')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Зберегти спогад' }));
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
  expect(duplicateApi.candidates).toHaveBeenCalledWith(expect.anything(), [photo.size]);
  expect(request.mock.calls.find(([, init]) => init.method === 'PUT')?.[1].body).toBe(photo);
});

it('blocks a metadata-only file pick and keeps any earlier selection', async () => {
  const { user, files, folder } = await openDialog();
  const sidecar = new File(['metadata'], '._clip.MOV');
  await user.upload(files, sidecar);
  expect(screen.getByRole('alert').textContent).toMatch(/немає підтримуваних/);
  const save = screen.getByRole('button', { name: 'Зберегти спогад' });
  expect(save).toHaveProperty('disabled', true);
  await user.upload(folder, photoIn('A'));
  await user.upload(files, sidecar);
  expect(screen.getByText('Вибрано файлів: 1')).toBeTruthy();
  expect(save).toHaveProperty('disabled', false);
});

it('recognizes photos and videos without a browser-provided MIME type', async () => {
  const { user, request, folder, props } = await openDialog();
  await user.upload(folder, [new File(['a'], 'a.HEIC'), new File(['b'], 'b.mp4')]);
  await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
  expect(
    request.mock.calls
      .filter(([url]) => url.endsWith('/memories/uploads'))
      .map(([, init]) => JSON.parse(String(init.body)).contentType),
  ).toEqual(['image/heic', 'video/mp4']);
  expect(
    request.mock.calls
      .filter(([, init]) => init.method === 'PUT')
      .map(([, init]) => new Headers(init.headers).get('Content-Type')),
  ).toEqual(['image/heic', 'video/mp4']);
});

it('preserves selections with identical path, size and mtime until their content is checked', async () => {
  const { user, request, folder, files, props } = await openDialog();
  const first = photoIn('Spring');
  const second = photoIn('Summer');
  const loose = new File(['photo'], '1.jpg', { type: 'image/jpeg', lastModified: 123 });
  await user.upload(folder, first);
  await user.upload(screen.getByLabelText('Додати папку'), second);
  await user.upload(folder, photoIn('Spring'));
  expect(screen.getByText('Вибрано файлів: 3')).toBeTruthy();
  await user.upload(files, loose);
  await user.upload(folder, new File(['text'], 'notes.txt', { type: 'text/plain' }));
  expect(screen.getByRole('alert').textContent).toMatch(/У папці немає/);
  expect(screen.getByText('Вибрано файлів: 4')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
  const uploads = request.mock.calls.filter(([, init]) => init.method === 'PUT');
  expect(uploads).toHaveLength(4);
  expect(uploads[0][1].body).toBe(first);
  expect(uploads[1][1].body).toBe(second);
  expect(uploads[3][1].body).toBe(loose);
});

it('accepts several dropped folders together and merges later folder picks', async () => {
  const { user, picker, folder, request, props } = await openDialog();
  fireEvent.drop(picker, { dataTransfer: { types: ['text/plain'] } });
  expect(screen.queryByText('Читаємо папки…')).toBeNull();
  const dataTransfer = {
    types: ['Files'],
    files: [
      photoIn('A'),
      photoIn('B/Subfolder'),
      new File(['metadata'], '._1.jpg'),
      new File(['?'], 'unknown'),
    ],
  };
  fireEvent.drop(picker, { dataTransfer });
  expect(await screen.findByText('Вибрано файлів: 2')).toBeTruthy();
  await user.upload(folder, [photoIn('C')]);
  expect(screen.getByText('Вибрано файлів: 3')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
  expect(request.mock.calls.filter(([url]) => url.endsWith('/memories/uploads'))).toHaveLength(3);
});

it('prevents accidental text memories on a failed drop and keeps previous valid files', async () => {
  const { user, folder, picker, request, props } = await openDialog();
  vi.spyOn(droppedMedia, 'readDroppedMedia').mockRejectedValue(new Error('unreadable'));
  const save = screen.getByRole('button', { name: 'Зберегти спогад' });
  fireEvent.drop(picker, { dataTransfer: {} });
  expect(await screen.findByRole('alert')).toHaveProperty(
    'textContent',
    expect.stringMatching(/Не вдалося прочитати/),
  );
  expect(save).toHaveProperty('disabled', true);
  expect(request).not.toHaveBeenCalled();
  const photo = photoIn('Summer');
  await user.upload(folder, photo);
  fireEvent.drop(picker, { dataTransfer: {} });
  await screen.findByRole('alert');
  await user.click(save);
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
  expect(request.mock.calls.find(([, init]) => init.method === 'PUT')?.[1].body).toBe(photo);
});

it.each(['clear', 'close'])('ignores a pending drop after %s', async (action) => {
  const { user, picker, request, props, rerender } = await openDialog();
  let finish!: (files: File[]) => void;
  const pending = new Promise<File[]>((resolve) => {
    finish = resolve;
  });
  vi.spyOn(droppedMedia, 'readDroppedMedia').mockReturnValue(pending);
  fireEvent.drop(picker, { dataTransfer: {} });
  expect(screen.getByRole('button', { name: 'Зберегти спогад' })).toHaveProperty('disabled', true);
  expect(screen.getByText('Читаємо папки…')).toBeTruthy();
  if (action === 'clear') {
    await user.click(screen.getByRole('button', { name: 'Очистити вибір' }));
  } else {
    await user.keyboard('{Escape}');
    expect(props.closeDialog).toHaveBeenCalled();
    rerender(<UploadDialog {...props} activeDialog={undefined} />);
    rerender(<UploadDialog {...props} activeDialog="MEMORY" />);
  }
  await user.upload(screen.getByLabelText('Обрати папку'), photoIn('New'));
  await act(async () => {
    finish([photoIn('Old'), photoIn('Other')]);
  });
  expect(screen.getByText('Вибрано файлів: 1')).toBeTruthy();
  expect(request).not.toHaveBeenCalled();
});

it('creates a separate memory per supported folder file, including duplicate names in subfolders', async () => {
  const { user, request, folder, props } = await openDialog('NEW');
  expect(folder.hasAttribute('webkitdirectory')).toBe(true);
  const photo = new File(['photo'], '1.jpg', { type: 'image/jpeg' });
  const nested = new File(['nested'], '1.jpg', {
    type: 'image/jpeg',
    lastModified: Date.parse('2019-04-08T03:39:18Z'),
  });
  Object.defineProperty(nested, 'webkitRelativePath', { value: 'Trip/Subfolder/1.jpg' });
  const video = new File(['video'], '2.mp4', { type: 'video/mp4' });
  await user.upload(folder, [
    photo,
    new File(['metadata'], '._1.jpg', { type: 'image/jpeg' }),
    new File(['text'], 'notes.txt', { type: 'text/plain' }),
    nested,
    new File([], 'empty.jpg', { type: 'image/jpeg' }),
    video,
    new File(['?'], 'unknown'),
  ]);
  expect(screen.getByText('Вибрано файлів: 3')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
  const calls = request.mock.calls;
  expect(calls.filter(([url]) => url.endsWith('/albums'))).toHaveLength(1);
  const memories = calls.filter(([url]) => url.endsWith('/collections/7/memories/uploads'));
  expect(memories).toHaveLength(3);
  for (const [index, file] of [photo, nested, video].entries()) {
    const path = `/collections/7/memories/${index + 1}/assets`;
    expect(JSON.parse(String(memories[index][1].body))).toEqual({
      title: 'Море',
      albumId: 9,
      filename: file.name,
      contentType: file.type,
      sizeBytes: file.size,
      fileModifiedAt: new Date(file.lastModified).toISOString(),
    });
    expect(calls.find(([url]) => url.endsWith(path + '/asset/upload'))?.[1].body).toBe(file);
    expect(calls.some(([url]) => url.endsWith(path + '/asset/complete'))).toBe(false);
  }
});

it('blocks an unsupported-only folder before creating an album and recovers with an individual photo', async () => {
  const { user, request, folder, files, props } = await openDialog('NEW');
  await user.upload(folder, new File(['text'], 'notes.txt', { type: 'text/plain' }));
  expect(screen.getByRole('alert').textContent).toMatch(/У папці немає/);
  const save = screen.getByRole('button', { name: 'Зберегти спогад' });
  expect(save).toHaveProperty('disabled', true);
  await user.click(save);
  expect(request).not.toHaveBeenCalled();
  const photo = new File(['photo'], '1.jpg', { type: 'image/jpeg' });
  await user.upload(files, photo);
  expect(screen.queryByRole('alert')).toBeNull();
  await user.click(save);
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
  expect(
    request.mock.calls.filter(([, init]) => init.method === 'PUT').map(([, init]) => init.body),
  ).toEqual([photo]);
});

it('keeps individual-file validation and supports explicitly clearing the selection for a text memory', async () => {
  const { user, request, files, props } = await openDialog();
  await user.upload(files, new File(['text'], 'notes.txt', { type: 'text/plain' }));
  const save = screen.getByRole('button', { name: 'Зберегти спогад' });
  await user.click(save);
  expect(props.setError).toHaveBeenCalledWith(
    'До спогаду можна додавати лише зображення та відео.',
  );
  expect(request).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Очистити вибір' }));
  await user.click(save);
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
  expect(request).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(request.mock.calls[0][1].body))).toEqual({ title: 'Море', albumId: 8 });
});

const match: Match = {
  id: '0',
  assetId: 'asset1',
  memoryId: 81,
  title: 'Літо',
  albumIds: [7],
  assetCount: 1,
  previewUrl: null,
  createdAt: '2024-05-06',
  capturedAt: null,
  captureTimeUnzoned: false,
};

async function reviewMatch(album: number | 'NEW' = 8, matches: Match[] = [match]) {
  const dialog = await openDialog(album);
  vi.mocked(duplicateApi.candidates).mockResolvedValue({ sizes: [5], incomplete: false });
  vi.spyOn(duplicateApi, 'matches').mockResolvedValue({ matches, hasMore: false });
  const { user, files } = dialog;
  await user.upload(files, photoIn('Renamed'));
  await user.click(screen.getByRole('button', { name: 'Зберегти спогад' }));
  const choice = await screen.findByLabelText(/Дія для/);
  return { ...dialog, choice };
}
it('skips an existing original by default without creating an album or draft', async () => {
  const { user, request, props } = await reviewMatch('NEW', [
    { ...match, fileModifiedAt: '2019-04-08T03:39:18Z' },
  ]);
  expect(screen.getByText(/2019/)).toBeTruthy();
  expect(screen.getByText('Усі файли вже є в колекції.')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Закрити' }));
  await waitFor(() => expect(props.setActiveDialog).toHaveBeenCalledWith(undefined));
  expect(request).not.toHaveBeenCalled();
});
it.each([0, 7])(
  'never offers a link to destination %i when it would remove memberships or repeat one',
  async (album) => {
    const { user, request, choice, props } = await reviewMatch(album);
    expect(screen.queryByRole('option', { name: 'Додати до альбому' })).toBeNull();
    await user.selectOptions(choice, 'copy');
    await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
    await waitFor(() => expect(props.showSavedMemories).toHaveBeenCalledWith(album));
    expect(request.mock.calls.filter(([, init]) => init.method === 'PUT')).toHaveLength(1);
    expect(duplicateApi.recheck).not.toHaveBeenCalled();
  },
);
it('links a chosen multi-asset memory only once and only with explicit confirmation', async () => {
  const link = vi.spyOn(duplicateApi, 'link').mockResolvedValue(undefined);
  const second = { ...match, memoryId: 82, assetId: 'asset2', assetCount: 2 };
  const { user, choice, request, props } = await reviewMatch(8, [match, second]);
  await user.selectOptions(screen.getByLabelText('Наявний спогад'), 'asset2');
  await user.selectOptions(choice, 'link');
  const save = screen.getByRole('button', { name: 'Зберегти спогади' });
  await user.click(save);
  expect(link).not.toHaveBeenCalled();
  await user.click(screen.getByRole('checkbox'));
  await user.click(save);
  await waitFor(() => expect(props.showSavedMemories).toHaveBeenCalledWith(8));
  expect(link).toHaveBeenCalledWith(expect.objectContaining({ collectionId: 7 }), second, 8);
  expect(request).not.toHaveBeenCalled();
});
it('keeps one file from a repeated group and preserves independent files', async () => {
  const { files, user, request, props } = await openDialog();
  vi.mocked(hashing.hashFiles).mockResolvedValue(['a', 'a', 'b']);
  await user.upload(files, [photoIn('A'), photoIn('B'), photoIn('C')]);
  await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
  await screen.findByRole('option', { name: 'Зберегти один' });
  expect(request).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
  expect(request.mock.calls.filter(([, init]) => init.method === 'PUT')).toHaveLength(2);
});
it('checks again after going back and warns if the index is incomplete', async () => {
  const { props, request, user } = await reviewMatch();
  await user.click(screen.getByRole('button', { name: 'Назад' }));
  vi.mocked(duplicateApi.candidates).mockResolvedValue({ sizes: [], incomplete: true });
  await user.click(screen.getByRole('button', { name: 'Зберегти спогад' }));
  await screen.findByText(/охоплює ще не всі/);
  expect(request).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
});
it('offers bypass only for recoverable failures and reports simultaneous duplicates', async () => {
  const { user, files, request } = await openDialog();
  vi.mocked(duplicateApi.candidates).mockRejectedValue(new TypeError('network'));
  vi.mocked(duplicateApi.recheck).mockResolvedValue({
    matches: [{ ...match, id: 'asset' }],
    hasMore: false,
  });
  await user.upload(files, photoIn('A'));
  await user.click(screen.getByRole('button', { name: 'Зберегти спогад' }));
  expect(request).not.toHaveBeenCalled();
  await user.click(await screen.findByRole('button', { name: 'Завантажити без перевірки' }));
  await screen.findByText(/Обидва спогади збережено/);
  expect(screen.queryByRole('button', { name: 'Продовжити завантаження' })).toBeNull();
});
it('fails closed when duplicate checks are forbidden', async () => {
  const { props, user, files, request } = await openDialog('NEW');
  vi.mocked(duplicateApi.candidates).mockRejectedValue(new ApiError(403, 'Заборонено'));
  await user.upload(files, photoIn('A'));
  await user.click(screen.getByRole('button', { name: 'Зберегти спогад' }));
  await waitFor(() => expect(props.handleRequestError).toHaveBeenCalled());
  expect(request).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Завантажити без перевірки' })).toBeNull();
});

it.each(['link', 'copy'])(
  'reviews every outstanding %s after a stale link, with no writes on close',
  async (secondChoice) => {
    const { user, files, props, request } = await openDialog();
    vi.mocked(duplicateApi.candidates).mockResolvedValue({ sizes: [5], incomplete: false });
    const second = { ...match, id: '1', memoryId: 82, assetId: 'second' };
    vi.spyOn(duplicateApi, 'matches').mockResolvedValue({
      matches: [match, second],
      hasMore: false,
    });
    const link = vi.spyOn(duplicateApi, 'link').mockRejectedValueOnce(new ApiError(409, 'Зміни'));
    await user.upload(files, [photoIn('A'), photoIn('B')]);
    await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
    const choices = await screen.findAllByLabelText(/Дія для/);
    await user.selectOptions(choices[0], 'link');
    await user.selectOptions(choices[1], secondChoice);
    await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
    await waitFor(() => expect(props.handleRequestError).toHaveBeenCalled());
    await user.click(screen.getByRole('button', { name: 'Продовжити завантаження' }));
    expect(await screen.findAllByLabelText(/Дія для/)).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Закрити' }));
    await waitFor(() => expect(props.setActiveDialog).toHaveBeenCalledWith(undefined));
    expect(link).toHaveBeenCalledTimes(1);
    expect(request).not.toHaveBeenCalled();
  },
);

it('expires an upload whose completion confirmation fails on resume', async () => {
  const { user, files } = await openDialog();
  const put = vi.spyOn(api, 'uploadFile').mockRejectedValueOnce(new TypeError('network'));
  vi.spyOn(api, 'completeUpload')
    .mockRejectedValueOnce(new ApiError(500, 'Помилка'))
    .mockRejectedValueOnce(new ApiError(404, 'Немає'));
  await user.upload(files, photoIn('A'));
  await user.click(screen.getByRole('button', { name: 'Зберегти спогад' }));
  await user.click(await screen.findByRole('button', { name: 'Продовжити завантаження' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Термін завантаження минув');
  expect(put).toHaveBeenCalledTimes(1);
});

it('clears bypass when adding files after a failed check', async () => {
  const { user, files } = await openDialog();
  vi.mocked(duplicateApi.candidates).mockRejectedValue(new TypeError('network'));
  await user.upload(files, photoIn('A'));
  await user.click(screen.getByRole('button', { name: 'Зберегти спогад' }));
  await screen.findByRole('button', { name: 'Завантажити без перевірки' });
  await user.upload(files, photoIn('B'));
  expect(screen.queryByRole('button', { name: 'Завантажити без перевірки' })).toBeNull();
});
