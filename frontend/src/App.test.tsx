import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
  await user.click(screen.getByRole('button', { name: 'Обліковий запис' }));
  await user.click(screen.getByRole('menuitem', { name: 'Вийти' }));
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
  expect(screen.queryByRole('link', { name: 'На головну Authentik' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Обліковий запис' })).toBeTruthy();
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
  expect(screen.getByRole('button', { name: 'Тип медіа · Відео' })).toBeTruthy();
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
  expect(screen.getByRole('link', { name: 'На головну Authentik' }).getAttribute('href')).toBe('/');
  expect(window.location.pathname).toBe('/');
  window.history.back();
  expect(await screen.findByRole('heading', { name: 'Адміністрування' })).toBeTruthy();
});

it('redirects a member who visits the admin URL', async () => {
  window.history.replaceState(null, '', '/admin');
  render(<App />);
  await screen.findByRole('heading', { name: collection.name });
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

it('switches collections by keyboard, applies permissions and keeps creation reachable', async () => {
  const user = userEvent.setup();
  vi.mocked(api.listCollections).mockResolvedValue([
    { ...collection, canManage: true },
    { ...collection, id: 8, name: 'Дім', canContribute: false },
  ]);
  render(<App />);
  const trigger = await screen.findByRole('button', { name: 'Змінити колекцію · Подорож' });
  expect(screen.getAllByRole('button', { name: 'Доступ до колекції' })).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Додати спогад' })).toBeTruthy();
  await user.click(trigger);
  await user.keyboard('{ArrowDown}{Enter}');
  expect(await screen.findByRole('heading', { name: 'Дім' })).toBeTruthy();
  expect(document.activeElement).toBe(trigger);
  expect(screen.queryByRole('button', { name: 'Доступ до колекції' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Додати спогад' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Відкрити видалені спогади' })).toBeNull();
  await user.click(trigger);
  await user.click(screen.getByRole('menuitem', { name: 'Створити колекцію' }));
  expect(screen.getByRole('dialog', { name: 'Нова колекція' })).toBeTruthy();
});

it('updates the media filter and result count by keyboard and closes the menu on Escape', async () => {
  const user = userEvent.setup();
  vi.mocked(api.listMemoryPreviews).mockImplementation(async (_token, _id, options) => ({
    items: [],
    nextCursor: null,
    hasMore: false,
    totalItems: options.mediaType === 'VIDEO' ? 4 : 10,
  }));
  render(<App />);
  const latest = await screen.findByRole('tab', { name: 'Останні' });
  expect(await within(latest).findByText('2')).toBeTruthy();
  await user.click(latest);
  await user.keyboard('{ArrowRight}');
  const filter = screen.getByRole('button', { name: 'Тип медіа · Усі типи' });
  await user.click(filter);
  await user.keyboard('{End}{Enter}');
  expect(document.activeElement).toBe(filter);
  expect(filter.getAttribute('aria-label')).toBe('Тип медіа · Відео');
  expect(
    await within(screen.getByRole('tab', { name: 'Усі спогади' })).findByText('4'),
  ).toBeTruthy();
  await user.click(filter);
  expect(document.activeElement).toBe(
    screen.getByRole('menuitemradio', { name: 'Відео', checked: true }),
  );
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('menu')).toBeNull();
  expect(document.activeElement).toBe(filter);
});

it('selects the entire album from an empty selection and ignores a late response after leaving', async () => {
  const user = userEvent.setup();
  await openCachedCollection();
  await user.click(screen.getByText(beach.name));
  expect(screen.queryByRole('group', { name: 'Дії з вибраними спогадами' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Тип медіа · Усі типи' }));
  await user.click(screen.getByRole('menuitem', { name: 'Вибрати всі спогади в альбомі' }));
  expect(await screen.findByText('Вибрано 2')).toBeTruthy();
  let complete!: (ids: number[]) => void;
  vi.mocked(api.listAlbumMemorySelection).mockReturnValueOnce(
    new Promise((resolve) => {
      complete = resolve;
    }),
  );
  await user.click(screen.getByRole('button', { name: 'Вибрати всі спогади в альбомі Пляж' }));
  await user.click(screen.getByRole('button', { name: 'Усі альбоми' }));
  await act(async () => complete([1, 2]));
  expect(screen.queryByRole('group', { name: 'Дії з вибраними спогадами' })).toBeNull();
});

it('opens a single selected memory and hides contribution actions for a viewer', async () => {
  const user = userEvent.setup();
  vi.mocked(api.listCollections).mockResolvedValue([{ ...collection, canContribute: false }]);
  vi.mocked(api.listMemoryPreviews).mockResolvedValue({
    items: [{ memory: first, assetId: null }],
    nextCursor: null,
    hasMore: false,
    totalItems: 1,
  });
  render(<App />);
  await user.click(await screen.findByRole('tab', { name: 'Усі спогади' }));
  await user.click(await screen.findByRole('button', { name: 'Додати спогад Море до вибраних' }));
  const actions = within(screen.getByRole('group', { name: 'Дії з вибраними спогадами' }));
  expect(actions.queryByRole('button', { name: 'Видалити вибрані' })).toBeNull();
  expect(actions.queryByRole('button', { name: /до альбому/ })).toBeNull();
  await user.click(actions.getByRole('button', { name: 'Відкрити вибраний спогад' }));
  expect(await screen.findByRole('dialog', { name: 'Спогад Море' })).toBeTruthy();
});

it('uses the paper plane for desktop photo drags and clears the album on cancellation', async () => {
  const photo: Memory['assets'][number] = {
    id: 'a',
    filename: 'sea.jpg',
    contentType: 'image/jpeg',
    sizeBytes: 500,
    status: 'READY',
    previewStatus: 'READY',
    previewUrl: '/preview',
    previewUrlExpiresAt: null,
    viewUrl: null,
    viewUrlExpiresAt: null,
    downloadUrl: null,
  };
  vi.mocked(api.listMemoryPreviews).mockResolvedValue({
    items: [{ memory: { ...first, assets: [photo] }, assetId: photo.id }],
    nextCursor: null,
    hasMore: false,
    totalItems: 1,
  });
  await openCachedCollection();
  await userEvent.click(screen.getByRole('tab', { name: 'Усі спогади' }));
  const card = await screen.findByRole('article');
  const album = screen.getByRole('button', { name: /Пляж/ });
  const dataTransfer = { setData: vi.fn(), setDragImage: vi.fn() };
  expect(card.draggable).toBe(true);
  expect(card.querySelector('img')?.draggable).toBe(false);
  fireEvent.dragStart(card, { dataTransfer });
  expect(dataTransfer.setDragImage).toHaveBeenCalledWith(
    expect.objectContaining({ tagName: 'IMG', width: 1, height: 1 }),
    0,
    0,
  );
  expect(document.querySelectorAll('.memory-drag-airplane')).toHaveLength(1);
  fireEvent.dragEnter(album, { dataTransfer });
  expect(album.classList.contains('receiving-drop')).toBe(true);
  fireEvent.dragEnd(card, { dataTransfer });
  expect(document.querySelector('.memory-drag-airplane')).toBeNull();
  expect(album.classList.contains('receiving-drop')).toBe(false);
  fireEvent.drop(album, { dataTransfer });
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('accepts a touch drop on the next page of mobile albums only after confirmation', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const firstPage = [1, 2, 3, 4].map((id) => ({ ...beach, id, name: `Альбом ${id}` }));
  vi.mocked(api.listAlbumSummaries).mockImplementation(async (_, __, page = 0) => ({
    items: page === 0 ? firstPage : [beach],
    page,
    size: 4,
    totalItems: 5,
    hasMore: page === 0,
  }));
  const update = vi.spyOn(api, 'updateAlbumMembership').mockResolvedValue({
    ...first,
    albumIds: [beach.id],
  });
  render(<App />);
  const target = await screen.findByText(beach.name);
  const original = document.elementFromPoint;
  try {
    document.elementFromPoint = () => target;
    fireEvent(window, new CustomEvent('gugum-memory-drag', { detail: first }));
    fireEvent(
      window,
      new CustomEvent('gugum-memory-touch-drag-end', { detail: { memory: first, x: 50, y: 90 } }),
    );
  } finally {
    document.elementFromPoint = original;
  }
  const dialog = within(screen.getByRole('dialog', { name: 'Змінити альбоми спогаду' }));
  expect(update).not.toHaveBeenCalled();
  await userEvent.click(dialog.getByRole('button', { name: 'Так, додати' }));
  expect(update).toHaveBeenCalledWith(
    session.accessToken,
    collection.id,
    first.id,
    beach.id,
    'ADD',
  );
});

it('uses the freshly loaded named album for the first bulk add', async () => {
  vi.spyOn(api, 'listAlbums').mockResolvedValue([beach]);
  vi.mocked(api.listMemoryPreviews).mockResolvedValue({
    items: [{ memory: first, assetId: null }],
    nextCursor: null,
    totalItems: 1,
    hasMore: false,
  });
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole('tab', { name: /Усі спогади/ }));
  await user.click(await screen.findByRole('button', { name: /Додати спогад Море до вибраних/ }));
  await user.click(screen.getByRole('button', { name: /Додати або перемістити вибрані/ }));
  const dialog = within(
    await screen.findByRole('dialog', { name: 'Альбом для вибраних спогадів' }),
  );
  expect(dialog.getByLabelText('Альбом')).toHaveProperty('value', String(beach.id));
  expect(dialog.getByLabelText('Дія')).toHaveProperty('value', 'ADD');
});
