import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { UploadDialog } from './UploadDialog';
import * as droppedMedia from './droppedMedia';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openDialog(album: number | 'NEW' = 8) {
  let nextId = 1;
  const request = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/memories')) return Response.json({ id: nextId++ });
    if (url.endsWith('/albums')) return Response.json({ id: 9 });
    if (url.endsWith('/assets')) return Response.json({ assetId: 'asset' });
    if (init.method === 'PUT' || url.endsWith('/complete'))
      return new Response(null, { status: 204 });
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
    setSelectedAlbumId: vi.fn(),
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

it('combines successive folders and individual files without re-adding the same folder', async () => {
  const { user, request, folder, files, props } = await openDialog();
  const first = photoIn('Spring');
  const second = photoIn('Summer');
  const loose = new File(['photo'], '1.jpg', { type: 'image/jpeg', lastModified: 123 });
  await user.upload(folder, first);
  await user.upload(screen.getByLabelText('Додати папку'), second);
  await user.upload(folder, photoIn('Spring'));
  expect(screen.getByText('Ці файли вже вибрано.')).toBeTruthy();
  await user.upload(files, loose);
  await user.upload(folder, new File(['text'], 'notes.txt', { type: 'text/plain' }));
  expect(screen.getByRole('alert').textContent).toMatch(/У папці немає/);
  expect(screen.getByText('Вибрано файлів: 3')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
  const uploads = request.mock.calls.filter(([, init]) => init.method === 'PUT');
  expect(uploads).toHaveLength(3);
  expect(uploads[0][1].body).toBe(first);
  expect(uploads[1][1].body).toBe(second);
  expect(uploads[2][1].body).toBe(loose);
});

it('accepts several dropped folders together and merges later folder picks', async () => {
  const { user, picker, folder, request, props } = await openDialog();
  fireEvent.drop(picker, { dataTransfer: { types: ['text/plain'] } });
  expect(screen.queryByText('Читаємо папки…')).toBeNull();
  const dataTransfer = {
    types: ['Files'],
    files: [photoIn('A'), photoIn('B/Subfolder'), new File(['?'], 'unknown')],
  };
  fireEvent.drop(picker, { dataTransfer });
  expect(await screen.findByText('Вибрано файлів: 2')).toBeTruthy();
  await user.upload(folder, [photoIn('A'), photoIn('C')]);
  expect(screen.getByText('Вибрано файлів: 3')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Зберегти спогади' }));
  await waitFor(() => expect(props.revalidateVisibleData).toHaveBeenCalledWith(7));
  expect(request.mock.calls.filter(([url]) => url.endsWith('/memories'))).toHaveLength(3);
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
  const nested = new File(['nested'], '1.jpg', { type: 'image/jpeg' });
  Object.defineProperty(nested, 'webkitRelativePath', { value: 'Trip/Subfolder/1.jpg' });
  const video = new File(['video'], '2.mp4', { type: 'video/mp4' });
  await user.upload(folder, [
    photo,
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
  const memories = calls.filter(([url]) => url.endsWith('/collections/7/memories'));
  expect(memories).toHaveLength(3);
  for (const [, init] of memories) {
    expect(JSON.parse(String(init.body))).toEqual({ title: 'Море', albumId: 9 });
  }
  for (const [index, file] of [photo, nested, video].entries()) {
    const path = `/collections/7/memories/${index + 1}/assets`;
    const metadata = calls.find(([url]) => url.endsWith(path));
    expect(JSON.parse(String(metadata?.[1].body))).toEqual({
      filename: file.name,
      contentType: file.type,
      sizeBytes: file.size,
    });
    expect(calls.find(([url]) => url.endsWith(path + '/asset/upload'))?.[1].body).toBe(file);
    expect(calls.some(([url]) => url.endsWith(path + '/asset/complete'))).toBe(true);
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
