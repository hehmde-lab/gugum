import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { UploadDialog } from './UploadDialog';

afterEach(() => {
  cleanup();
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
  render(<UploadDialog {...props} activeDialog="MEMORY" />);
  await user.type(screen.getByLabelText('Назва спогаду'), 'Море');
  if (album === 'NEW') await user.type(screen.getByLabelText('Назва нового альбому'), 'Літо');
  const folder = screen.getByLabelText('Обрати папку');
  const files = screen.getByLabelText('Обрати файли');
  return { user, request, folder, files, props };
}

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
