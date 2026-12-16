import { StrictMode } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from './App';
import { api, ApiError, type Memory } from './api';

const session = { email: 'family@example.org', accessToken: 'local', role: 'MEMBER' };
const collection = {
  id: 7,
  name: 'Подорож',
  description: null,
  global: false,
  createdByEmail: session.email,
  createdAt: '2026-01-01',
  canManage: false,
  canContribute: true,
  accessList: [],
};
const first: Memory = {
  id: 1,
  title: 'Море',
  description: 'На пляжі',
  assets: [],
  albumIds: [0],
  createdAt: '2026-04-01',
  createdByEmail: session.email,
};
const second = { ...first, id: 2, title: 'Ліс', description: null };

const beach = {
  id: 8,
  name: 'Пляж',
  activeMemoryCount: 2,
  noAlbum: false,
  previews: [],
  createdByEmail: session.email,
  createdAt: first.createdAt,
  description: null,
};

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  localStorage.setItem('gugum-session', JSON.stringify(session));
  vi.spyOn(api, 'authMode').mockResolvedValue({ mode: 'local' });
  vi.spyOn(api, 'listCollections').mockResolvedValue([collection]);
  vi.spyOn(api, 'listUsers').mockResolvedValue([]);
  vi.spyOn(api, 'listAlbumSummaries').mockResolvedValue({
    items: [],
    page: 0,
    hasMore: false,
    totalItems: 0,
    size: 4,
  });
  vi.spyOn(api, 'listLatestMemories').mockResolvedValue([first, second]);
  vi.spyOn(api, 'listMemoryPreviews').mockResolvedValue({
    items: [],
    nextCursor: null,
    hasMore: false,
    totalItems: 0,
  });
  vi.spyOn(api, 'getMemory').mockImplementation(async (_token, _collection, id) =>
    id === first.id ? first : second,
  );
  vi.spyOn(api, 'listAlbumMemorySelection').mockResolvedValue([1, 2]);
  vi.spyOn(api, 'updateMemory').mockResolvedValue({ ...first, title: 'Хвилі' });
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openFirst() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Відкрити спогад Море' }));
  return user;
}

it('saves contributor edits on blur, changes memory and closes on Escape', async () => {
  const user = await openFirst();
  const input = await screen.findByRole('textbox', { name: 'Назва спогаду' });
  await user.clear(input);
  await user.type(input, 'Хвилі');
  expect(api.updateMemory).not.toHaveBeenCalled();
  await user.tab();
  expect(api.updateMemory).toHaveBeenCalledWith(
    session.accessToken,
    7,
    1,
    'Хвилі',
    first.description,
  );
  await user.click(screen.getByRole('button', { name: 'Наступний спогад' }));
  const dialog = await screen.findByRole('dialog', { name: 'Спогад Ліс' });
  expect(within(dialog).getByDisplayValue('Ліс')).toBeTruthy();
  expect(within(dialog).queryByDisplayValue('Хвилі')).toBeNull();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('keeps the draft after a rejected save and lets the contributor retry', async () => {
  vi.mocked(api.updateMemory).mockRejectedValueOnce(new Error('Помилка збереження'));
  const user = await openFirst();
  const input = await screen.findByRole('textbox', { name: 'Назва спогаду' });
  await user.clear(input);
  await user.type(input, 'Хвилі');
  await user.tab();
  const dialog = within(screen.getByRole('dialog'));
  expect(await dialog.findByText('Помилка збереження')).toBeTruthy();
  await user.click(dialog.getByDisplayValue('Хвилі'));
  await user.tab();
  expect(api.updateMemory).toHaveBeenCalledTimes(2);
  expect(dialog.queryByText('Помилка збереження')).toBeNull();
});

it('keeps edit and delete controls out of a read-only viewer', async () => {
  vi.mocked(api.listCollections).mockResolvedValue([{ ...collection, canContribute: false }]);
  await openFirst();
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByRole('heading', { name: first.title })).toBeTruthy();
  expect(dialog.queryByRole('textbox')).toBeNull();
  expect(dialog.queryByRole('button', { name: 'Видалити спогад' })).toBeNull();
});

it('reports a rejected detail request without opening a viewer', async () => {
  vi.mocked(api.getMemory).mockRejectedValue(new ApiError(403, 'Немає доступу'));
  await openFirst();
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Немає доступу');
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('clears navigation and cached content when a different member signs in', async () => {
  const user = await openFirst();
  await screen.findByRole('dialog');
  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: 'Вийти' }));
  expect(sessionStorage.getItem('gugum-navigation')).toBeNull();
  const another = { email: 'other@example.org', role: 'MEMBER' as const, accessToken: 'other' };
  vi.spyOn(api, 'login').mockResolvedValue(another);
  vi.mocked(api.listLatestMemories).mockResolvedValue([]);
  vi.mocked(api.listAlbumSummaries).mockClear();
  await user.type(screen.getByLabelText('Електронна пошта'), another.email);
  await user.type(screen.getByLabelText('Пароль'), 'test-value');
  await user.click(screen.getByRole('button', { name: 'Увійти' }));
  await screen.findByText('У вибраному альбомі ще немає спогадів.');
  expect(screen.queryByText(first.title)).toBeNull();
  expect(vi.mocked(api.listAlbumSummaries).mock.calls[0]?.[0]).toBe(another.accessToken);
});

it.each([
  { email: session.email, area: 'HUB' },
  { email: 'other@example.org', area: 'MEMORIES' },
])('opens Memories directly and ignores obsolete or unrelated state for $email', async (saved) => {
  sessionStorage.setItem(
    'gugum-navigation',
    JSON.stringify({ ...saved, collectionId: 42, albumId: 8, memoryView: 'ALL' }),
  );
  render(<App />);
  expect(await screen.findByRole('tab', { name: 'Останні', selected: true })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'До сервісів' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Вийти' })).toBeTruthy();
  expect(api.listLatestMemories).toHaveBeenCalledTimes(1);
  expect(api.listLatestMemories).toHaveBeenCalledWith(
    session.accessToken,
    collection.id,
    undefined,
    expect.any(AbortSignal),
  );
});

it('restores the saved collection, album, page and filter across a refresh', async () => {
  vi.mocked(api.listCollections).mockResolvedValue([
    { ...collection, id: 1, name: 'Дім' },
    collection,
  ]);
  vi.mocked(api.listAlbumSummaries).mockResolvedValue({
    items: [beach],
    totalItems: 5,
    page: 1,
    size: 4,
    hasMore: false,
  });
  sessionStorage.setItem(
    'gugum-navigation',
    JSON.stringify({
      email: session.email,
      area: 'MEMORIES',
      collectionId: collection.id,
      albumId: beach.id,
      albumPage: 1,
      memoryView: 'ALL',
      mediaTypeFilter: 'VIDEO',
    }),
  );
  const app = (
    <StrictMode>
      <App />
    </StrictMode>
  );
  const firstVisit = render(app);
  expect(await screen.findByRole('tab', { name: beach.name, selected: true })).toBeTruthy();
  firstVisit.unmount();
  render(app);
  expect(await screen.findByRole('tab', { name: beach.name, selected: true })).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Спогади в колекції Подорож' })).toBeTruthy();
  expect(screen.getByText('2 / 2')).toBeTruthy();
  expect(screen.getByRole('combobox', { name: 'Тип медіа' })).toHaveProperty('value', 'VIDEO');
});

it('keeps a direct admin URL for a platform owner and returns to the saved memories view', async () => {
  const user = userEvent.setup();
  sessionStorage.setItem(
    'gugum-navigation',
    JSON.stringify({ email: session.email, collectionId: collection.id, memoryView: 'ALL' }),
  );
  window.history.replaceState(null, '', '/admin');
  vi.mocked(api.authMode).mockResolvedValue({ mode: 'platform' });
  vi.spyOn(api, 'currentUser').mockResolvedValue({ ...session, accessToken: '', role: 'OWNER' });
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Адміністрування' })).toBeTruthy();
  expect(window.location.pathname).toBe('/admin');
  expect(api.listCollections).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'До спогадів' }));
  expect(await screen.findByRole('tab', { name: 'Усі спогади', selected: true })).toBeTruthy();
  expect(window.location.pathname).toBe('/');
  window.history.back();
  expect(await screen.findByRole('heading', { name: 'Адміністрування' })).toBeTruthy();
});

it('redirects a member who visits the admin URL', async () => {
  window.history.replaceState(null, '', '/admin');
  render(<App />);
  await screen.findByRole('heading', { name: 'Сімейні спогади' });
  expect(window.location.pathname).toBe('/');
  expect(screen.queryByText('Адміністрування')).toBeNull();
});

async function openCachedCollection(mobile = false) {
  if (mobile)
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  const user = userEvent.setup();
  vi.mocked(api.listAlbumSummaries).mockResolvedValue({
    items: [beach],
    totalItems: 1,
    page: 0,
    size: 4,
    hasMore: false,
  });
  render(<App />);
  await screen.findByText('Пляж');
  await screen.findByText(first.title);
  return () => user.click(screen.getByRole('button', { name: 'Оновити видимі дані' }));
}

it.each(['feed', 'desktop albums', 'mobile albums'])(
  'discards cached memories and albums on a denied %s refresh',
  async (target) => {
    const refresh = await openCachedCollection(target === 'mobile albums');
    const denied = new ApiError(403, 'Доступ відкликано');
    if (target === 'feed') vi.mocked(api.listLatestMemories).mockRejectedValueOnce(denied);
    else vi.mocked(api.listAlbumSummaries).mockRejectedValueOnce(denied);
    await refresh();
    expect(screen.queryByText(first.title)).toBeNull();
    expect(screen.queryByText('Пляж')).toBeNull();
    expect(screen.getByText('Доступ відкликано')).toBeTruthy();
  },
);

it('expires an invalid session on a cached refresh', async () => {
  const refresh = await openCachedCollection();
  vi.mocked(api.listMemoryPreviews).mockRejectedValueOnce(
    new ApiError(401, 'Сеанс завершився', true),
  );
  await refresh();
  expect(localStorage.getItem('gugum-session')).toBeNull();
  expect(screen.queryByText(first.title)).toBeNull();
  expect(screen.getByRole('button', { name: 'Увійти' })).toBeTruthy();
});

it('preserves cached content on a transient refresh failure', async () => {
  const refresh = await openCachedCollection();
  vi.mocked(api.listLatestMemories).mockRejectedValueOnce(new ApiError(503, 'Тимчасова помилка'));
  vi.mocked(api.listAlbumSummaries).mockRejectedValueOnce(new ApiError(503, 'Тимчасова помилка'));
  await refresh();
  expect(screen.getByText(first.title)).toBeTruthy();
  expect(screen.getByText('Пляж')).toBeTruthy();
  expect(screen.getByText('Дані не вдалося оновити')).toBeTruthy();
});
