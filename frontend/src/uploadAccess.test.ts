import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, setPlatformAuth, type Session } from './api';

const member: Session = {
  subject: 'a'.repeat(64),
  accessToken: '',
  role: 'MEMBER',
  email: 'member@example.test',
};

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  setPlatformAuth(true);
  vi.stubGlobal('fetch', fetchMock);
  document.cookie = 'XSRF-TOKEN=old; path=/';
});

afterEach(() => {
  setPlatformAuth(false);
  document.cookie = 'XSRF-TOKEN=; max-age=0; path=/';
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

it('rechecks the same platform identity, collection and CSRF token before resuming', async () => {
  fetchMock
    .mockResolvedValueOnce(Response.json(member))
    .mockResolvedValueOnce(Response.json({ id: 7, canContribute: true }))
    .mockImplementationOnce(async () => {
      document.cookie = 'XSRF-TOKEN=current; path=/';
      return Response.json({ token: 'current' });
    })
    .mockResolvedValueOnce(new Response(null, { status: 204 }));

  expect(await api.recheckUploadAccess(member, 7)).toBe(true);
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    '/api/auth/me',
    '/api/collections/7',
    '/api/auth/csrf',
  ]);
  await api.uploadFile(member, 7, 1, 'sample', new File(['ok'], 'sample.jpg'));
  expect(new Headers(fetchMock.mock.calls[3][1]?.headers).get('X-XSRF-TOKEN')).toBe('current');
});

it.each([undefined, 'b'.repeat(64)])(
  'stops on a missing or changed subject (%s)',
  async (subject) => {
    fetchMock.mockResolvedValueOnce(Response.json({ ...member, subject }));
    expect(await api.recheckUploadAccess(member, 7)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  },
);

it.each([
  { id: 7, canContribute: false },
  { id: 8, canContribute: true },
])('stops if contribution access to the original collection is missing', async (collection) => {
  fetchMock
    .mockResolvedValueOnce(Response.json(member))
    .mockResolvedValueOnce(Response.json(collection));
  expect(await api.recheckUploadAccess(member, 7)).toBe(false);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('does not resume if the CSRF cookie is out of sync', async () => {
  fetchMock
    .mockResolvedValueOnce(Response.json(member))
    .mockResolvedValueOnce(Response.json({ id: 7, canContribute: true }))
    .mockResolvedValueOnce(Response.json({ token: 'different' }));
  expect(await api.recheckUploadAccess(member, 7)).toBe(false);
});

it('does not retry local permission denials', async () => {
  setPlatformAuth(false);
  expect(await api.recheckUploadAccess({ ...member, accessToken: 'local' }, 7)).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
});

it('stops before sending a write if the CSRF cookie disappears', async () => {
  document.cookie = 'XSRF-TOKEN=; max-age=0; path=/';
  fetchMock.mockResolvedValueOnce(Response.json({ token: 'missing' }));
  await expect(
    api.uploadFile(member, 7, 1, 'sample', new File(['ok'], 'sample.jpg')),
  ).rejects.toMatchObject({ status: 403 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/csrf');
});

it('does not count a login page as a successful upload', async () => {
  fetchMock.mockResolvedValueOnce(new Response('<html></html>'));
  await expect(
    api.uploadFile(member, 7, 1, 'sample', new File(['ok'], 'sample.jpg')),
  ).rejects.toThrow(TypeError);
});

it.each([
  { id: 'other', status: 'READY' },
  { id: 'sample', status: 'PENDING_UPLOAD' },
])('rejects completion without proof of the requested ready asset', async (asset) => {
  fetchMock.mockResolvedValueOnce(Response.json(asset));
  await expect(api.completeUpload(member, 7, 1, 'sample')).rejects.toThrow(TypeError);
});

it('accepts confirmation for the original asset', async () => {
  const asset = { id: 'sample', status: 'READY' };
  fetchMock.mockResolvedValueOnce(Response.json(asset));
  await expect(api.completeUpload(member, 7, 1, 'sample')).resolves.toEqual(asset);
});

it('sends the original file timestamp on attachment uploads when available', async () => {
  const fileModifiedAt = '2019-04-08T03:39:18.123Z';
  const file = new File(['ok'], 'sample.jpg', { lastModified: Date.parse(fileModifiedAt) });
  fetchMock.mockImplementation(async () => Response.json({ assetId: 'sample' }));
  await api.createUpload(member.accessToken, 7, 1, file);
  expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ fileModifiedAt });

  Object.defineProperty(file, 'lastModified', { value: NaN });
  await api.createUpload(member.accessToken, 7, 1, file);
  expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).not.toHaveProperty('fileModifiedAt');
});

it('binds each platform write in a batch to the original subject', async () => {
  const file = new File(['ok'], 'sample.jpg');
  fetchMock
    .mockResolvedValueOnce(Response.json({ id: 9 }))
    .mockResolvedValueOnce(Response.json({ memoryId: 1, assetId: 'sample' }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json({ id: 'sample', status: 'READY' }));
  await api.createAlbum(member, 7, 'QA', '');
  await api.createMemoryUpload(member, 7, { title: 'QA', albumId: 9 }, file);
  await api.uploadFile(member, 7, 1, 'sample', file);
  await api.completeUpload(member, 7, 1, 'sample');
  for (const [, init] of fetchMock.mock.calls) {
    expect(new Headers(init?.headers).get('X-Gugum-Upload-Subject')).toBe(member.subject);
  }
});

it('stops platform uploads if the original identity is unavailable', async () => {
  await expect(
    api.uploadFile(
      { ...member, subject: undefined },
      7,
      1,
      'sample',
      new File(['ok'], 'sample.jpg'),
    ),
  ).rejects.toMatchObject({ status: 403 });
  expect(fetchMock).not.toHaveBeenCalled();
});

it('keeps local uploads on bearer authentication', async () => {
  setPlatformAuth(false);
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await api.uploadFile(
    { ...member, accessToken: 'local' },
    7,
    1,
    'sample',
    new File(['ok'], 'sample.jpg'),
  );
  const headers = new Headers(fetchMock.mock.calls[0][1]?.headers);
  expect(headers.get('Authorization')).toBe('Bearer local');
  expect(headers.has('X-Gugum-Upload-Subject')).toBe(false);
});
