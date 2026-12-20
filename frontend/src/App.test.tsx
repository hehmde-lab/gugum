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

it('keeps the phone collection private in the browser and identifies it by kind', async () => {
  const user = userEvent.setup();
  vi.mocked(api.listCollections).mockResolvedValue([
    { ...collection, id: 1, name: 'З телефона', canManage: true },
    { ...collection, phone: true, name: 'З телефона' },
  ]);
  vi.mocked(api.listLatestMemories).mockResolvedValue([]);
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Змінити колекцію · З телефона' }));
  expect(screen.getByRole('button', { name: 'Доступ до колекції' })).toBeTruthy();
  await user.click(screen.getByRole('menuitemradio', { name: /Лише для вас/ }));
  expect(await screen.findByText('Тут з’являться фото з телефона')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Створити альбом' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Доступ до колекції' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Синхронізація' })).toBeNull();
});

async function openFirst() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Відкрити спогад Море' }));
  return user;
}

it('dates both feeds and the grid slider by capture, modification, then addition time', async () => {
  const capturedAt = '2020-12-31T23:30:00Z';
  const fileModifiedAt = '2019-04-08T03:39:18Z';
  const memories = [
    { ...first, capturedAt, captureTimeUnzoned: true, fileModifiedAt },
    { ...second, capturedAt: null, fileModifiedAt },
    { ...first, id: 3, title: 'Гори' },
  ];
  vi.mocked(api.listLatestMemories).mockResolvedValue(memories);
  vi.mocked(api.listMemoryPreviews).mockResolvedValue({
    items: memories.map((memory) => ({ memory, assetId: null })),
    nextCursor: null,
    hasMore: false,
    totalItems: memories.length,
  });
  render(<App />);
  const checkDates = async () => {
    const cards = await screen.findAllByRole('article');
    expect(cards.map((card) => card.querySelector('time')?.dateTime)).toEqual([
      '2020-12-31T23:30:00',
      fileModifiedAt,
      first.createdAt,
    ]);
    for (const card of cards) expect(card.querySelector('time')?.title).toMatch(/^Створено /);
    expect(cards[0].querySelector('time')?.textContent).toContain('2020');
    expect(cards[0].dataset.memoryCreatedAt).toBe(capturedAt);
    expect(cards[0].dataset.memoryUnzoned).toBe('true');
    expect(cards[1].dataset.memoryCreatedAt).toBe(fileModifiedAt);
    expect(cards[1].dataset.memoryUnzoned).toBeUndefined();
  };
  await checkDates();
  await userEvent.click(screen.getByRole('tab', { name: 'Усі спогади' }));
  await checkDates();
});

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
  await screen.findByText('У колекції ще немає спогадів.');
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
    undefined,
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

it('localizes only the seeded family collection and keeps private names unchanged', async () => {
  const user = userEvent.setup();
  const family = {
    ...collection,
    name: 'Family memories',
    description: 'Default collection shared by the family.',
  };
  vi.mocked(api.listCollections).mockResolvedValue([{ ...family, id: 1, global: true }, family]);
  render(<App />);
  await user.click(
    await screen.findByRole('button', { name: 'Змінити колекцію · Сімейні спогади' }),
  );
  expect(
    screen.getByRole('menuitemradio', { name: /Спільна колекція для всієї сім’ї/ }),
  ).toBeTruthy();
  expect(
    screen.getByRole('menuitemradio', { name: /Family memories.*Default collection/ }),
  ).toBeTruthy();
});

it('uses a readable platform label, excludes the owner and shares by subject', async () => {
  const user = userEvent.setup();
  const owner = { ...session, role: 'MEMBER' as const, subject: 'a'.repeat(64), accessToken: '' };
  const recipient = {
    email: 'member-1234567890abcdef@gugum.invalid',
    subject: 'b'.repeat(64),
    name: '',
  };
  vi.mocked(api.authMode).mockResolvedValue({ mode: 'platform' });
  vi.spyOn(api, 'currentUser').mockResolvedValue(owner);
  vi.mocked(api.listCollections).mockResolvedValue([{ ...collection, canManage: true }]);
  vi.spyOn(api, 'listEligibleUsers').mockResolvedValue([{ ...owner, name: '' }, recipient]);
  vi.spyOn(api, 'grantUserAccess').mockResolvedValue({
    id: 12,
    userEmail: recipient.email,
    userSubject: recipient.subject,
    permission: 'VIEW',
    role: null,
  });
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Доступ до колекції' }));
  const picker = await screen.findByRole('combobox', { name: 'Користувач' });
  expect(within(picker).queryByRole('option', { name: owner.email })).toBeNull();
  await user.selectOptions(picker, 'Користувач 1234567890abcdef');
  expect(screen.getByText(/видаляти спогади назавжди/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Додати користувача' }));
  expect(api.grantUserAccess).toHaveBeenCalledWith('', collection.id, recipient.subject, 'VIEW');
});

it('refreshes visible permissions and newly shared collections without a page reload', async () => {
  const refresh = await openCachedCollection();
  let finishOlderRequest!: (collections: (typeof collection)[]) => void;
  vi.mocked(api.listCollections).mockReturnValueOnce(
    new Promise((resolve) => {
      finishOlderRequest = resolve;
    }),
  );
  await refresh();
  vi.mocked(api.listCollections).mockResolvedValue([
    { ...collection, canContribute: false },
    { ...collection, id: 11, name: 'Дім' },
  ]);
  await refresh();
  await act(async () => finishOlderRequest([collection]));
  expect(screen.queryByRole('button', { name: 'Додати спогад' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Змінити колекцію · Подорож' }));
  expect(screen.getByRole('menuitemradio', { name: /Дім/ })).toBeTruthy();
});

const familyFallback = { ...collection, global: true, id: 1, name: 'Сімейні спогади' };

async function delayCollectionRefresh() {
  const refresh = await openCachedCollection();
  let finish!: (collections: (typeof collection)[]) => void;
  vi.mocked(api.listCollections).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await refresh();
  return (next: (typeof collection)[]) => act(async () => finish(next));
}

it.each([
  ['Додати спогад', 'Назва спогаду'],
  ['Створити альбом', 'Назва альбому'],
])('never retargets a private %s draft to the family collection', async (action, label) => {
  const user = userEvent.setup();
  const finish = await delayCollectionRefresh();
  vi.spyOn(api, 'listAlbums').mockResolvedValue([beach]);
  const open = () => user.click(screen.getByRole('button', { name: action }));
  await open();
  await user.type(await screen.findByLabelText(label), 'Приватна назва');
  if (action === 'Додати спогад') {
    await user.upload(
      screen.getByLabelText('Обрати файли'),
      new File(['a'], 'a.jpg', { type: 'image/jpeg' }),
    );
    expect(screen.getByText('Вибрано файлів: 1')).toBeTruthy();
  }
  await finish([familyFallback]);
  expect(screen.getByRole('heading', { name: familyFallback.name })).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  await open();
  expect(await screen.findByLabelText(label)).toHaveProperty('value', '');
  expect(screen.queryByText('Вибрано файлів: 1')).toBeNull();
});

it('ignores an upload opener that resolves after losing access to the collection', async () => {
  const finish = await delayCollectionRefresh();
  let release!: (albums: (typeof beach)[]) => void;
  vi.spyOn(api, 'listAlbums').mockReturnValueOnce(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Додати спогад' }));
  await finish([familyFallback]);
  await act(async () => release([beach]));
  expect(screen.queryByRole('dialog')).toBeNull();
});

const deletedAt = '2026-04-01T12:00:00.123456Z';
const trashed = (id: number) => ({ id, deletedAt });

function trashPage(page: number, totalItems: number) {
  const items = Array.from(
    { length: Math.min(24, Math.max(0, totalItems - page * 24)) },
    (_, i) => ({
      ...first,
      id: page * 24 + i + 1,
      title: 'Кадр ' + (page * 24 + i + 1),
      deletedByEmail: session.email,
      deletedAt,
      purgeAt: first.createdAt,
    }),
  );
  return { items, page, size: 24, totalItems, hasMore: (page + 1) * 24 < totalItems };
}

it('pages trash, keeps selections across pages and confirms a snapshot before permanent deletion', async () => {
  const user = userEvent.setup();
  await openCachedCollection();
  const calls: string[] = [];
  let total = 25;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push(url);
    if (url.endsWith('/deleted/selection'))
      return Response.json(Array.from({ length: total }, (_, i) => trashed(i + 1)));
    if (init.method === 'DELETE') {
      total--;
      return new Response(null, { status: 204 });
    }
    return Response.json(trashPage(url.includes('page=1') ? 1 : 0, total));
  });
  await user.click(screen.getByRole('button', { name: 'Відкрити видалені спогади' }));
  expect(calls).toEqual(['/api/collections/7/memories/deleted?page=0&size=24']);
  const dialog = within(await screen.findByRole('dialog'));
  await user.click(dialog.getByRole('button', { name: 'Вибрати сторінку' }));
  await user.click(dialog.getByRole('button', { name: 'Наступна сторінка' }));
  expect(await dialog.findByText('Кадр 25')).toBeTruthy();
  expect(dialog.getByText('Вибрано 24')).toBeTruthy();
  await user.click(dialog.getByRole('button', { name: 'Очистити вибір' }));
  await user.click(dialog.getByRole('button', { name: 'Вибрати всі' }));
  expect(await dialog.findByText('Вибрано 25')).toBeTruthy();
  await user.click(dialog.getByRole('button', { name: 'Вибрати спогад Кадр 25' }));
  await user.click(dialog.getByRole('button', { name: 'Видалити вибрані назавжди' }));
  expect(calls).toHaveLength(3);
  expect(screen.getByText('24')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Так, видалити вибрані' }));
  expect(await screen.findByText('Кадр 1')).toBeTruthy();
  expect(calls.filter((url) => /deleted\/\d+/.test(url))).toEqual(
    Array.from(
      { length: 24 },
      (_, i) =>
        '/api/collections/7/memories/deleted/' +
        (i + 1) +
        '?expectedDeletedAt=' +
        encodeURIComponent(deletedAt),
    ),
  );
});

it('stops after a failed restore group and retains only unconfirmed IDs for retry', async () => {
  const user = userEvent.setup();
  const page = trashPage(0, 6);
  const load = vi.spyOn(api, 'listDeletedMemories').mockResolvedValue(page);
  vi.spyOn(api, 'listDeletedSelection').mockResolvedValue(page.items);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const restore = vi.spyOn(api, 'restoreMemory').mockImplementation(async (_, __, id) => {
    await pending;
    if (id === 2) throw new TypeError('Failed to fetch');
    return first;
  });
  await openCachedCollection();
  await user.click(screen.getByRole('button', { name: 'Відкрити видалені спогади' }));
  await user.click(await screen.findByRole('button', { name: 'Вибрати всі' }));
  await user.click(screen.getByRole('button', { name: 'Відновити вибрані' }));
  expect(restore).toHaveBeenCalledTimes(4);
  expect(screen.getByText('Відновлено: 0 із 6')).toBeTruthy();
  load.mockResolvedValue({
    ...page,
    items: page.items.filter((m) => [2, 5, 6].includes(m.id)),
    totalItems: 3,
  });
  await act(async () => release());
  expect(screen.getByRole('alert').textContent).toMatch(/Відновлено: 3 із 6.*з’єднання/);
  expect(screen.getByText('Вибрано 3')).toBeTruthy();
  restore.mockResolvedValue(first);
  load.mockResolvedValue(trashPage(0, 0));
  await user.click(screen.getByRole('button', { name: 'Відновити вибрані' }));
  expect(restore.mock.calls.slice(4).map((call) => call[2])).toEqual([2, 5, 6]);
  expect(await screen.findByText('У видалених спогадах поки порожньо.')).toBeTruthy();
});

it('drops stale and expired trash IDs without adding a newly deleted memory to a retry', async () => {
  const user = userEvent.setup();
  const load = vi.spyOn(api, 'listDeletedMemories').mockResolvedValue(trashPage(0, 5));
  vi.spyOn(api, 'listDeletedSelection')
    .mockResolvedValueOnce([1, 2, 3, 4, 5].map(trashed))
    .mockResolvedValue([
      trashed(2),
      { id: 3, deletedAt: '2026-04-01T12:00:00.123457Z' },
      trashed(5),
      trashed(6),
    ]);
  const restore = vi.spyOn(api, 'restoreMemory').mockImplementation(async (_, __, id) => {
    if (id === 1) throw new ApiError(404, 'Не знайдено');
    if (id === 2) throw new ApiError(410, 'Термін відновлення минув.');
    if (id === 3) throw new TypeError('Failed to fetch');
    return first;
  });
  await openCachedCollection();
  await user.click(screen.getByRole('button', { name: 'Відкрити видалені спогади' }));
  await user.click(await screen.findByRole('button', { name: 'Вибрати всі' }));
  await user.click(screen.getByRole('button', { name: 'Відновити вибрані' }));
  expect(await screen.findByText('Вибрано 1')).toBeTruthy();
  load.mockResolvedValue(trashPage(0, 0));
  await user.click(screen.getByRole('button', { name: 'Відновити вибрані' }));
  expect(restore.mock.calls.map((call) => call[2])).toEqual([1, 2, 3, 4, 5]);
});

it('binds restore and permanent deletion to the precise deletion time and drops stale selections', async () => {
  const user = userEvent.setup();
  const page = trashPage(0, 1);
  const later = '2026-04-01T12:00:00.123457Z';
  const load = vi.spyOn(api, 'listDeletedMemories').mockResolvedValue(page);
  await openCachedCollection();
  const writes: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (init.method === 'DELETE' || init.method === 'POST') writes.push(url);
    return new Response(null, { status: 409 });
  });
  await user.click(screen.getByRole('button', { name: 'Відкрити видалені спогади' }));
  await user.click(await screen.findByRole('button', { name: 'Вибрати спогад Кадр 1' }));
  await user.click(screen.getByRole('button', { name: 'Видалити вибрані назавжди' }));
  load.mockResolvedValue({ ...page, items: [{ ...page.items[0], deletedAt: later }] });
  await user.click(screen.getByRole('button', { name: 'Так, видалити вибрані' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/повторно/);
  expect(
    screen.getByRole('button', { name: 'Вибрати спогад Кадр 1' }).getAttribute('aria-pressed'),
  ).toBe('false');
  expect(screen.queryByText('Вибрано 1')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Відновити' }));
  expect(writes).toEqual([
    '/api/collections/7/memories/deleted/1?expectedDeletedAt=' + encodeURIComponent(deletedAt),
    '/api/collections/7/memories/deleted/1/restore?expectedDeletedAt=' + encodeURIComponent(later),
  ]);
});

it('closes private trash and discards its snapshot if selection access is denied', async () => {
  const user = userEvent.setup();
  vi.spyOn(api, 'listDeletedMemories').mockResolvedValue(trashPage(0, 3));
  vi.spyOn(api, 'listDeletedSelection').mockRejectedValue(new ApiError(403, 'Доступ відкликано'));
  await openCachedCollection();
  await user.click(screen.getByRole('button', { name: 'Відкрити видалені спогади' }));
  await user.click(await screen.findByRole('button', { name: 'Вибрати всі' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('alert').textContent).toBe('Доступ відкликано');
  expect(screen.queryByText('Кадр 1')).toBeNull();
});

it('removes deleted content on a delayed downgrade to view-only access', async () => {
  const finish = await delayCollectionRefresh();
  vi.spyOn(api, 'listDeletedMemories').mockResolvedValue({
    ...trashPage(0, 1),
    items: [
      {
        ...first,
        title: 'Видалений кадр',
        deletedByEmail: session.email,
        deletedAt: first.createdAt,
        purgeAt: first.createdAt,
      },
    ],
  });
  await userEvent.click(screen.getByRole('button', { name: 'Відкрити видалені спогади' }));
  await screen.findByText('Видалений кадр');
  await finish([{ ...collection, canContribute: false }]);
  expect(screen.queryByText('Видалений кадр')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('opens the account menu at its last item with ArrowUp and restores focus on Escape', async () => {
  const user = userEvent.setup();
  render(<App />);
  const account = await screen.findByRole('button', { name: 'Обліковий запис' });
  account.focus();
  await user.keyboard('{ArrowUp}');
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Вийти' }));
  await user.keyboard('{Escape}');
  expect(document.activeElement).toBe(account);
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

it('clears the previous media filter when switching collections', async () => {
  const user = userEvent.setup();
  vi.mocked(api.listCollections).mockResolvedValue([collection, familyFallback]);
  render(<App />);
  await user.click(await screen.findByRole('tab', { name: 'Усі спогади' }));
  await user.click(screen.getByRole('button', { name: 'Тип медіа · Усі типи' }));
  await user.click(screen.getByRole('menuitemradio', { name: 'Відео' }));
  await user.click(screen.getByRole('button', { name: 'Змінити колекцію · Подорож' }));
  await user.click(screen.getByRole('menuitemradio', { name: /Сімейні спогади/ }));
  await user.click(screen.getByRole('tab', { name: 'Усі спогади' }));
  expect(screen.getByRole('button', { name: 'Тип медіа · Усі типи' })).toBeTruthy();
});

it.each([true, false])(
  'reveals the chosen upload destination after saving (album selected %s)',
  async (selected) => {
    const other = { ...beach, id: 12, name: 'Літо' };
    vi.spyOn(api, 'listAlbums').mockResolvedValue([beach, other]);
    vi.spyOn(api, 'createMemory').mockResolvedValue(first);
    if (selected) {
      vi.mocked(api.listAlbumSummaries).mockResolvedValue({
        items: [beach, other],
        totalItems: 2,
        page: 0,
        size: 4,
        hasMore: false,
      });
    }
    const { user } = openPeople(true, (path) =>
      Response.json(
        path.includes('/face-reviews') ? { items: [], total: 0, hasMore: false } : people,
      ),
    );
    if (selected) {
      await user.click(await screen.findByText(beach.name));
    }
    await user.click(await screen.findByRole('button', { name: 'Знайомі' }));
    await user.click(await screen.findByRole('button', { name: /Бабуся Олена/ }));
    await user.click(screen.getByRole('button', { name: 'Додати спогад' }));
    await user.selectOptions(await screen.findByLabelText('Альбом'), other.name);
    await user.type(screen.getByLabelText('Назва спогаду'), 'Море');
    await user.click(screen.getByRole('button', { name: 'Зберегти спогад' }));
    expect(screen.getByRole('button', { name: 'Тип медіа · Усі типи' })).toBeTruthy();
    expect(api.listMemoryPreviews).toHaveBeenLastCalledWith(
      session.accessToken,
      collection.id,
      expect.objectContaining({
        mediaType: 'ALL',
        albumId: selected ? other.id : undefined,
        personId: undefined,
      }),
      expect.any(AbortSignal),
    );
  },
);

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

it('uses collection dates for both calendar handles and applies the chosen calendar days once', async () => {
  const user = userEvent.setup();
  const bounds = vi.fn(async () => Response.json({ from: '2016-02-28', to: '2016-03-01' }));
  vi.stubGlobal('fetch', (url: string) =>
    url.includes('/date-bounds?')
      ? bounds()
      : Promise.resolve(Response.json({ people: [], categories: [] })),
  );
  await openCachedCollection();
  const trigger = screen.getByRole('button', { name: 'Дата створення' });
  expect(trigger.textContent).toContain('28.02.2016 – 01.03.2016');
  await user.click(trigger);
  const start = screen.getByRole<HTMLInputElement>('slider', { name: 'Початкова дата' });
  const end = screen.getByRole<HTMLInputElement>('slider', { name: 'Кінцева дата' });
  await user.tab();
  expect(document.activeElement).toBe(start);
  fireEvent.change(start, { target: { value: start.valueAsNumber + 1 } });
  expect(start.getAttribute('aria-valuetext')).toContain('29.02.2016');
  await user.tab();
  expect(document.activeElement).toBe(end);
  fireEvent.change(end, { target: { value: end.valueAsNumber - 2 } });
  expect(end.getAttribute('aria-valuetext')).toContain('29.02.2016');
  expect(api.listMemoryPreviews).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Застосувати' }));
  expect(vi.mocked(api.listMemoryPreviews).mock.lastCall?.[2].range).toMatchObject({
    from: '2016-02-29',
    to: '2016-02-29',
  });
  expect(bounds).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(trigger);
  await user.click(trigger);
  screen.getByRole('slider', { name: 'Кінцева дата' }).focus();
  await user.keyboard('{Delete}{Escape}');
  expect(document.activeElement).toBe(trigger);
  expect(trigger.textContent).toBe('29.02.2016 – 29.02.2016');
  expect(api.listMemoryPreviews).toHaveBeenCalledTimes(2);
});

it.each([200, 503, 403])(
  'keeps an icon-only calendar for missing bounds (%s) without retry loops',
  async (status) => {
    let resolve!: (response: Response) => void;
    const bounds = vi.fn(
      () =>
        new Promise<Response>((done) => {
          resolve = done;
        }),
    );
    vi.stubGlobal('fetch', (url: string) =>
      url.includes('/date-bounds?')
        ? bounds()
        : Promise.resolve(Response.json({ people: [], categories: [] })),
    );
    await openCachedCollection();
    const icon = () => screen.getByRole('button', { name: 'Дата створення' });
    expect(icon().textContent).toBe('');
    await act(async () => resolve(Response.json({ from: null, to: null }, { status })));
    expect(icon().textContent).toBe('');
    expect(icon().hasAttribute('title')).toBe(false);
    expect(screen.queryByText(/Дата створення/i)).toBeNull();
    expect(bounds).toHaveBeenCalledTimes(1);
    if (status === 403) {
      expect(screen.queryByText(first.title)).toBeNull();
      expect(screen.getByRole('alert').textContent).toContain('немає дозволу');
    }
  },
);

it('removes calendar bounds on a denied feed read and ignores late bounds responses', async () => {
  let resolve!: (response: Response) => void;
  const bounds = vi
    .fn(
      () =>
        new Promise<Response>((done) => {
          resolve = done;
        }),
    )
    .mockResolvedValueOnce(Response.json({ from: '2019-02-05', to: '2021-12-31' }));
  vi.stubGlobal('fetch', (url: string) =>
    url.includes('/date-bounds?')
      ? bounds()
      : Promise.resolve(Response.json({ people: [], categories: [] })),
  );
  const refresh = await openCachedCollection();
  expect(await screen.findByText('05.02.2019 – 31.12.2021')).toBeTruthy();
  vi.mocked(api.listMemoryPreviews).mockRejectedValueOnce(new ApiError(403, 'Доступ відкликано'));
  await refresh();
  expect(screen.queryByText('05.02.2019 – 31.12.2021')).toBeNull();
  await act(async () => resolve(Response.json({ from: '2000-01-01', to: '2021-12-31' })));
  expect(screen.getByRole('button', { name: 'Дата створення' }).textContent).toBe('');
  expect(bounds).toHaveBeenCalledTimes(2);
});

it('validates dates and bounds the latest feed, previews and whole-album selection to the same range', async () => {
  const user = userEvent.setup();
  await openCachedCollection();
  await user.click(screen.getByText(beach.name));
  await user.click(screen.getByRole('button', { name: 'Тип медіа · Усі типи' }));
  await user.click(screen.getByRole('menuitem', { name: 'Вибрати всі спогади в альбомі' }));
  expect(await screen.findByText('Вибрано 2')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Дата створення' }));
  const from = '2019-03-05';
  const to = '2019-03-06';
  fireEvent.change(screen.getByLabelText('Від'), { target: { value: from } });
  fireEvent.change(screen.getByLabelText('До'), { target: { value: '2018-01-01' } });
  await user.click(screen.getByRole('button', { name: 'Застосувати' }));
  expect(screen.getByRole('alert').textContent).toMatch(/Кінцева дата/);
  fireEvent.change(screen.getByLabelText('До'), { target: { value: to } });
  await user.click(screen.getByRole('button', { name: 'Застосувати' }));
  expect(screen.queryByText('Вибрано 2')).toBeNull();
  expect(await screen.findByText('За цей період спогадів немає.')).toBeTruthy();
  const range = { from, to, zone: Intl.DateTimeFormat().resolvedOptions().timeZone };
  expect(api.listLatestMemories).toHaveBeenLastCalledWith(
    session.accessToken,
    7,
    beach.id,
    expect.any(AbortSignal),
    range,
  );
  expect(vi.mocked(api.listMemoryPreviews).mock.lastCall?.[2]).toMatchObject({
    range,
    albumId: beach.id,
  });
  await user.click(screen.getByRole('button', { name: 'Тип медіа · Усі типи' }));
  await user.click(screen.getByRole('menuitem', { name: /в альбомі за цей період/ }));
  expect(api.listAlbumMemorySelection).toHaveBeenLastCalledWith(
    session.accessToken,
    7,
    beach.id,
    expect.any(AbortSignal),
    range,
  );
  await user.click(screen.getByRole('button', { name: 'Очистити фільтр дат' }));
  expect(screen.queryByText('Вибрано 2')).toBeNull();
  expect(vi.mocked(api.listMemoryPreviews).mock.lastCall?.[2].range).toBeUndefined();
});

it('distinguishes an empty filter from an empty album and explains whole-album selection', async () => {
  const user = userEvent.setup();
  await openCachedCollection();
  await user.click(screen.getByText(beach.name));
  await user.click(screen.getByRole('button', { name: 'Тип медіа · Усі типи' }));
  await user.click(screen.getByRole('menuitemradio', { name: 'Відео' }));
  expect(await screen.findByText('За цим фільтром відео немає.')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Тип медіа · Відео' }));
  await user.click(
    screen.getByRole('menuitem', { name: 'Вибрати весь альбом незалежно від фільтра' }),
  );
  expect(await screen.findByText('Вибрано 2')).toBeTruthy();
  expect(screen.getByText('Вибрано також спогади, яких не видно за цим фільтром.')).toBeTruthy();
  const download = vi.spyOn(api, 'downloadArchive').mockRejectedValue(new ApiError(409, 'empty'));
  await user.click(screen.getByRole('button', { name: 'Завантажити файли з вибраних спогадів' }));
  expect(download).toHaveBeenCalledWith(session.accessToken, collection.id, [1, 2]);
  expect(
    await screen.findByText('У вибраних спогадах немає файлів для завантаження.'),
  ).toBeTruthy();
  expect(screen.queryByText(/Вибрано також/)).toBeNull();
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

async function openBulkTrash(ids: number[], write: () => Promise<Response>) {
  const user = userEvent.setup();
  const writes = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(write);
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
    init.method === 'DELETE' || init.method === 'POST'
      ? writes(url, init)
      : Promise.resolve(Response.json({ people: [], categories: [] })),
  );
  vi.mocked(api.listAlbumMemorySelection).mockResolvedValue(ids);
  await openCachedCollection();
  await user.click(screen.getByText(beach.name));
  await user.click(screen.getByRole('button', { name: 'Тип медіа · Усі типи' }));
  await user.click(screen.getByRole('menuitem', { name: 'Вибрати всі спогади в альбомі' }));
  await user.click(await screen.findByRole('button', { name: 'Видалити вибрані' }));
  expect(writes).not.toHaveBeenCalled();
  const confirm = () =>
    user.click(screen.getByRole('button', { name: 'Так, перемістити вибрані' }));
  await confirm();
  return { user, writes, confirm };
}

it('moves 6938 selected memories to trash in sequential batches after one confirmation', async () => {
  const ids = Array.from({ length: 6938 }, (_, i) => i + 1);
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { writes, user } = await openBulkTrash(ids, async () => {
    await wait;
    return new Response(null, { status: 204 });
  });
  expect(writes.mock.calls.length).toBe(1);
  await user.keyboard('{Escape}');
  expect(screen.getByRole('dialog')).toBeTruthy();
  await act(async () => release());
  expect(writes).toHaveBeenCalledTimes(70);
  writes.mock.calls.forEach(([url, init], i) => {
    expect(url).toBe('/api/collections/7/memories/trash');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ memoryIds: ids.slice(i * 100, i * 100 + 100) });
  });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText(/^Вибрано \d/)).toBeNull();
});

it('keeps unconfirmed memories selected for retry after an interrupted move to trash', async () => {
  const ids = Array.from({ length: 201 }, (_, i) => i + 1);
  let count = 0;
  const { writes, confirm } = await openBulkTrash(ids, async () => {
    if (++count === 2) {
      const offline = new TypeError('Failed to fetch');
      vi.mocked(api.listMemoryPreviews).mockRejectedValueOnce(offline);
      vi.mocked(api.listAlbumSummaries).mockRejectedValueOnce(offline);
      throw offline;
    }
    return new Response(null, { status: 204 });
  });
  expect(writes).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Вибрано 101')).toBeTruthy();
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByRole('alert').textContent).toMatch(/Підтверджено переміщення 100.*Спробуйте/);
  await confirm();
  expect(
    writes.mock.calls.slice(2).flatMap(([, init]) => JSON.parse(String(init.body)).memoryIds),
  ).toEqual(ids.slice(100));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('stops a move to trash and clears cached content when access is denied', async () => {
  const ids = Array.from({ length: 101 }, (_, i) => i + 1);
  const { writes } = await openBulkTrash(ids, async () => new Response(null, { status: 403 }));
  expect(writes).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText(beach.name)).toBeNull();
  expect(screen.queryByText(/^Вибрано \d/)).toBeNull();
  expect(screen.getByRole('alert').textContent).toContain('немає дозволу');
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
it('uses the paper plane for desktop photo drags and clears the album on cancellation', async () => {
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

const samplePhoto = {
  assetId: 'asset-1',
  memoryId: 1,
  previewUrl: '/preview',
  x: 0.1,
  y: 0.2,
  w: 0.3,
  h: 0.4,
};
const grandma = {
  category: 'person',
  id: 'person-1',
  name: 'Бабуся Олена',
  count: 1,
  portrait: samplePhoto,
};
const people = {
  enabled: true,
  generation: 4,
  revision: 5,
  people: [grandma],
  categories: [],
  pending: 1,
  queued: 0,
  failed: 0,
  completed: 1,
};

function openPeople(
  owner: boolean,
  request: (path: string, init: RequestInit) => Response,
  global = false,
  albumId?: number,
) {
  const user = userEvent.setup();
  vi.mocked(api.listCollections).mockResolvedValue([
    { ...collection, global, canManage: owner, canContribute: owner },
  ]);
  sessionStorage.setItem(
    'gugum-navigation',
    JSON.stringify({
      email: session.email,
      collectionId: 7,
      albumId,
      memoryView: 'ALL',
      mediaTypeFilter: 'VIDEO',
    }),
  );
  const fetch = vi.fn(async (path: string, init: RequestInit) => request(path, init));
  vi.stubGlobal('fetch', fetch);
  render(<App />);
  return { user, fetch };
}

it('keeps person filters in memory, switches panels with the keyboard and hides whole-memory actions', async () => {
  const { user } = openPeople(false, () => Response.json(people));
  vi.mocked(api.listMemoryPreviews).mockResolvedValue({
    items: [{ memory: first, assetId: null }],
    totalItems: 1,
    hasMore: false,
    nextCursor: null,
  });
  await user.click(await screen.findByRole('button', { name: 'Знайомі' }));
  await user.click(await screen.findByRole('button', { name: /Бабуся Олена/ }));
  await screen.findByText('Бабуся Олена · 1 фото');
  expect(api.listMemoryPreviews).toHaveBeenLastCalledWith(
    session.accessToken,
    7,
    expect.objectContaining({ mediaType: 'IMAGE', personId: 'person-1' }),
    expect.any(AbortSignal),
  );
  expect(
    screen.queryByRole('button', {
      name: /Перевірити підказки|Додати спогад Море до вибраних|Фото для перевірки/,
    }),
  ).toBeNull();
  expect(sessionStorage.getItem('gugum-navigation')).not.toContain('person-1');
  const toggle = screen.getByRole('button', { name: 'Знайомі' });
  screen.getByRole('button', { name: 'Альбоми' }).focus();
  await user.keyboard('{Enter}');
  expect(toggle.getAttribute('aria-pressed')).toBe('false');
  expect(screen.queryByRole('group', { name: 'Фільтр за іменем' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Зняти фільтр' }));
  expect(document.activeElement).toBe(toggle);
  expect(screen.getByRole('button', { name: 'Тип медіа · Відео' })).toBeTruthy();
  await user.keyboard(' ');
  expect(toggle.getAttribute('aria-pressed')).toBe('true');
});

it('clears private names after access is revoked', async () => {
  let denied = false;
  const { user } = openPeople(false, () =>
    denied ? new Response(null, { status: 403 }) : Response.json(people),
  );
  await user.click(await screen.findByRole('button', { name: 'Знайомі' }));
  await screen.findByRole('button', { name: /Бабуся Олена/ });
  denied = true;
  await user.click(screen.getByRole('button', { name: 'Оновити видимі дані' }));
  expect(screen.queryByText('Бабуся Олена')).toBeNull();
  cleanup();
});

it('clears portraits, person filter and grid when a detail request reveals a revoked grant', async () => {
  vi.mocked(api.listMemoryPreviews).mockResolvedValue({
    items: [{ memory: first, assetId: null }],
    totalItems: 1,
    hasMore: false,
    nextCursor: null,
  });
  const { user } = openPeople(false, () => Response.json(people));
  await user.click(await screen.findByRole('button', { name: 'Знайомі' }));
  await user.click(await screen.findByRole('button', { name: /Бабуся Олена/ }));
  await screen.findByText('Бабуся Олена · 1 фото');
  const denied = new ApiError(403, 'Доступ відкликано');
  vi.mocked(api.getMemory).mockRejectedValue(denied);
  vi.mocked(api.listMemoryPreviews).mockRejectedValue(denied);
  await user.click(await screen.findByRole('button', { name: 'Відкрити спогад Море' }));
  await screen.findByText('Доступ відкликано');
  expect(screen.queryByRole('region', { name: 'Знайомі' })).toBeNull();
  expect(screen.queryByText(/Бабуся Олена/)).toBeNull();
  expect(screen.queryByText('Море')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
});

const pet = { ...grandma, category: 'dog', id: 'dog1', name: 'Рекс' };
const both = { count: 1, category: 'both', id: 'category:both', name: 'Люди й тварини' };
const withPet = { ...people, categories: [both], people: [grandma, pet] };
const dog = {
  ...samplePhoto,
  category: 'dog',
  hasFace: false,
  id: 'detection',
  revision: 7,
  person: null,
};

const placeholder = { ...pet, id: 'dog2', name: 'Собака 1', placeholder: true, count: 2 };
const grouped = { ...withPet, people: [grandma, pet, placeholder] };
const member = { ...dog, person: placeholder };

async function openPending(status = 204, compare?: 'pages' | 'empty' | 'stale') {
  vi.mocked(api.listAlbumSummaries).mockResolvedValue({
    items: [beach],
    totalItems: 1,
    page: 0,
    size: 4,
    hasMore: false,
  });
  const items = [
    { ...dog, id: 'a', assetId: 'asset-a', candidates: [placeholder, pet] },
    { ...dog, id: 'b', assetId: 'asset-b', category: 'person', candidates: [] },
    { ...dog, id: 'c', candidates: [] },
  ];
  if (compare === 'pages') {
    items.push({ ...dog, id: 'e', assetId: 'asset-e', candidates: [] });
    items.push({ ...dog, id: 'f', assetId: 'asset-f', candidates: [] });
    items.push({
      ...dog,
      id: 'd',
      assetId: 'asset-d',
      revision: 9,
      previewUrl: '/d',
      candidates: [],
    });
  }
  const writes: unknown[] = [];
  const { user, fetch } = openPeople(
    false,
    (path, init) => {
      if (init.method === 'PUT') {
        writes.push([path, JSON.parse(String(init.body))]);
        if (status === 204) {
          const { otherFaceId } = JSON.parse(String(init.body));
          for (const item of [...items]) {
            if (path.includes('/faces/' + item.id + '/') || item.id === otherFaceId)
              items.splice(items.indexOf(item), 1);
          }
        }
        return new Response(null, { status });
      }
      const revision = 15 + writes.length;
      const pairing = path.startsWith('/api/collections/7/faces/a/pair?page=');
      if (pairing || path.includes('/face-reviews?pending=true')) {
        if (status === 403) return new Response(null, { status });
        const options = pairing ? items.slice(compare === 'empty' ? items.length : 2) : items;
        const start = path.endsWith('page=1') ? 2 : 0;
        return Response.json({
          revision: pairing && compare === 'stale' ? revision + 1 : revision,
          items: options.slice(start, start + 2),
          total: options.length,
          hasMore: options.length > start + 2,
        });
      }
      if (path.includes('/face-tags')) return Response.json([member]);
      if (path.includes('albumId='))
        return Response.json({
          ...grouped,
          revision,
          people: [],
          categories: [],
          reviewCount: items.length,
        });
      return Response.json({
        ...grouped,
        revision,
        reviewCount: items.length,
      });
    },
    false,
    beach.id,
  );
  await user.click(await screen.findByRole('button', { name: 'Знайомі' }));
  const open = await screen.findByRole('button', { name: 'Без групи · ' + items.length });
  open.focus();
  await user.keyboard('{Enter}');
  return { user, fetch, writes };
}

it('compares ungrouped pets across pages and creates one unnamed group as a viewer', async () => {
  const { user, writes, fetch } = await openPending(204, 'pages');
  const dialog = within(await screen.findByRole('dialog'));
  (await dialog.findByRole('button', { name: 'Порівняти з іншим фото' })).focus();
  await user.keyboard('{Enter}');
  await dialog.findByText('Сторінка 1');
  expect(document.activeElement).toBe(dialog.getByText('Назад'));
  await user.click(dialog.getByRole('button', { name: 'Наступна сторінка' }));
  await dialog.findByText('Сторінка 2');
  expect(fetch.mock.calls.map(([path]) => path).filter((path) => path.includes('/pair?'))).toEqual([
    '/api/collections/7/faces/a/pair?page=0',
    '/api/collections/7/faces/a/pair?page=1',
  ]);
  const choice = await dialog.findByRole('button', { name: 'Позначка 2' });
  await user.click(choice);
  expect(choice.getAttribute('aria-pressed')).toBe('true');
  expect(dialog.getByAltText('Перше фото').getAttribute('src')).toBe('/preview');
  expect(dialog.getByAltText('Друге фото').getAttribute('src')).toBe('/d');
  expect(writes).toHaveLength(0);
  await user.click(dialog.getByText('Створити групу без імені'));
  await screen.findByText('Створено групу без імені з двох фото.');
  await screen.findByRole('button', { name: 'Без групи · 4' });
  expect(writes).toEqual([
    [
      '/api/collections/7/faces/a/pair',
      { revision: 7, groupRevision: 15, otherFaceId: 'd', otherRevision: 9 },
    ],
  ]);
});

it.each([
  ['empty', /Інших фото тварин/],
  ['stale', /Дані змінилися/],
] as const)('blocks creating a pair when suggestions are %s', async (mode, message) => {
  const { user, writes } = await openPending(204, mode);
  const dialog = within(await screen.findByRole('dialog'));
  await user.click(await dialog.findByText('Порівняти з іншим фото'));
  await dialog.findByText(message);
  expect(dialog.queryByText('Створити групу без імені')).toBeNull();
  expect(writes).toHaveLength(0);
});

it('returns to the first pet on cancel and prevents resubmitting a stale pair', async () => {
  const { user, writes } = await openPending(409);
  const dialog = within(await screen.findByRole('dialog'));
  await user.click(await dialog.findByText('Порівняти з іншим фото'));
  await user.click(await dialog.findByText('Назад'));
  await dialog.findByText('Уся колекція · 1 із 3');
  expect(writes).toHaveLength(0);
  await user.click(dialog.getByText('Порівняти з іншим фото'));
  await user.click(await dialog.findByText('Створити групу без імені'));
  await dialog.findByText(/Дані змінилися/);
  expect(dialog.queryByText('Створити групу без імені')).toBeNull();
  expect(writes).toHaveLength(1);
});

it('reviews ranked pending matches, creates a group and confirms a dismissal without skipping the next photo', async () => {
  const { user, writes } = await openPending();
  const dialog = within(await screen.findByRole('dialog', { name: 'Позначки без групи' }));
  const matches = within(await dialog.findByRole('group', { name: 'Найближчі збіги' }));
  const options = matches.getAllByRole('button');
  expect(options.map((btn) => btn.textContent)).toEqual([
    expect.stringContaining('Собака 1'),
    expect.stringContaining('Рекс'),
  ]);
  await user.click(options[0]);
  expect(writes).toHaveLength(0);
  expect(document.activeElement).toBe(dialog.getByRole('button', { name: 'Скасувати' }));
  await user.click(dialog.getByRole('button', { name: 'Додати до групи' }));
  await dialog.findByText('Уся колекція · 1 із 2');
  expect(dialog.getByText('Хто в рамці?')).toBeTruthy();
  await user.click(dialog.getByRole('button', { name: 'Нова група' }));
  await user.type(dialog.getByLabelText('Ім’я для нової групи'), ' Олена {Enter}');
  await dialog.findByText('Уся колекція · 1 із 1');
  await user.click(dialog.getByRole('button', { name: 'Хибна позначка' }));
  expect(writes).toHaveLength(2);
  await user.click(dialog.getByRole('button', { name: 'Видалити хибну позначку' }));
  await screen.findByText('Усі позначки перевірено.');
  expect(writes).toEqual([
    [
      '/api/collections/7/faces/a/decision',
      { action: 'CONFIRM', revision: 7, groupRevision: 15, personId: 'dog2' },
    ],
    [
      '/api/collections/7/faces/b/decision',
      { action: 'NAME', revision: 7, groupRevision: 16, name: 'Олена' },
    ],
    ['/api/collections/7/faces/c/decision', { action: 'DISMISS', revision: 7, groupRevision: 17 }],
  ]);
  expect(screen.queryByRole('button', { name: /Без групи/ })).toBeNull();
});

it('chooses only compatible groups absent from the photo and returns from a depleted last page', async () => {
  const { user, writes, fetch } = await openPending();
  expect(fetch.mock.calls.some(([path]) => path.endsWith('/people?albumId=8'))).toBe(true);
  expect(screen.queryByRole('group', { name: 'Фільтр за іменем' })).toBeNull();
  const dialog = within(await screen.findByRole('dialog'));
  for (let i = 0; i < 2; i++)
    await user.click(await dialog.findByRole('button', { name: 'Наступна позначка' }));
  await dialog.findByText('Уся колекція · 3 із 3');
  await user.click(dialog.getByRole('button', { name: 'Вибрати групу' }));
  const groups = within(await dialog.findByRole('group', { name: 'Вибрати групу' }));
  expect(groups.getAllByRole('button')).toHaveLength(1);
  await user.click(groups.getByRole('button', { name: /Рекс/ }));
  await user.click(dialog.getByRole('button', { name: 'Додати до групи' }));
  await dialog.findByText('Уся колекція · 2 із 2');
  expect(writes).toEqual([
    [
      '/api/collections/7/faces/c/decision',
      { action: 'CONFIRM', revision: 7, groupRevision: 15, personId: 'dog1' },
    ],
  ]);
  await user.click(dialog.getByRole('button', { name: 'Попередня позначка' }));
  await user.click(dialog.getByRole('button', { name: /Рекс/ }));
  await user.click(dialog.getByRole('button', { name: 'Додати до групи' }));
  await dialog.findByText('Уся колекція · 1 із 1');
  expect(writes[1]).toEqual([
    '/api/collections/7/faces/a/decision',
    { action: 'CONFIRM', revision: 7, groupRevision: 16, personId: 'dog1' },
  ]);
});

it.each([404, 409])('blocks stale pending assignments on %s', async (status) => {
  const { user, writes } = await openPending(status);
  const dialog = within(await screen.findByRole('dialog'));
  await user.click(await dialog.findByRole('button', { name: /Рекс/ }));
  await user.click(dialog.getByRole('button', { name: 'Додати до групи' }));
  await dialog.findByText(/Дані змінилися/);
  expect(dialog.queryByRole('button', { name: 'Додати до групи' })).toBeNull();
  await user.click(dialog.getByRole('button', { name: 'Оновити позначки' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(writes).toHaveLength(1);
});

it('removes the pending review dialog after access is revoked', async () => {
  const { writes } = await openPending(403);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText('Собака 1')).toBeNull();
  expect(writes).toHaveLength(0);
});

async function openAnimalPairs(status = 204) {
  const other = { ...placeholder, id: 'dog3', name: 'Собака 2', count: 1 };
  const third = { ...other, id: 'dog4', name: 'Собака 3' };
  const suggestions = [
    { personId: 'dog2', targetId: 'dog3', score: 0.86 },
    { personId: 'dog2', targetId: 'dog4', score: 0.8 },
  ];
  const writes: unknown[] = [];
  const { user, fetch } = openPeople(false, (path, init) => {
    if (init.method === 'PUT') {
      const decision = JSON.parse(String(init.body));
      writes.push([path, decision]);
      if (status === 204) {
        if (decision.accept) suggestions.splice(0);
        else
          suggestions.splice(
            suggestions.findIndex((pair) => pair.targetId === decision.targetId),
            1,
          );
      }
      return new Response(null, { status });
    }
    if (path.includes('/face-reviews')) {
      if (status === 403) return new Response(null, { status });
      const more = path.includes('dog2') && path.includes('page=0');
      return Response.json({ items: [member], hasMore: more, total: more ? 2 : 1 });
    }
    return Response.json({
      ...grouped,
      revision: 5 + writes.length,
      people: [placeholder, other, third],
      suggestions,
    });
  });
  await user.click(await screen.findByRole('button', { name: 'Знайомі' }));
  const button = await screen.findByRole('button', { name: 'Схожі тварини · 2' });
  button.focus();
  await user.keyboard('{Enter}');
  return { user, fetch, writes };
}

it('compares suggested groups across pages and confirms a collection-wide merge explicitly', async () => {
  const { user, fetch, writes } = await openAnimalPairs();
  const dialog = within(await screen.findByRole('dialog', { name: 'Це та сама тварина?' }));
  await user.click(await dialog.findByRole('button', { name: 'Наступне фото · Собака 1' }));
  expect(dialog.getByText('2/2')).toBeTruthy();
  expect(
    fetch.mock.calls.some(([path]) => path.endsWith('/face-reviews?page=1&personId=dog2')),
  ).toBe(true);
  await user.click(dialog.getByRole('button', { name: 'Та сама тварина' }));
  expect(dialog.getByText(/У всій колекції.*Собака 1.*Собака 2/)).toBeTruthy();
  await user.click(dialog.getByRole('button', { name: 'Скасувати' }));
  expect(writes).toEqual([]);
  await user.click(dialog.getByRole('button', { name: 'Та сама тварина' }));
  await user.click(dialog.getByRole('button', { name: 'Об’єднати групи' }));
  await screen.findByText('Групи об’єднано.');
  expect(writes).toEqual([
    ['/api/collections/7/people/dog2/suggestion', { revision: 5, targetId: 'dog3', accept: true }],
  ]);
  expect(screen.queryByRole('button', { name: /Схожі тварини/ })).toBeNull();
});

it('rejects only the selected pair, refreshes remaining suggestions and closes with Escape', async () => {
  const { user, writes } = await openAnimalPairs();
  await user.click(await screen.findByRole('button', { name: 'Наступна пара' }));
  const dialog = within(await screen.findByRole('dialog'));
  await dialog.findByText('Собака 3');
  await user.click(dialog.getByRole('button', { name: 'Різні тварини' }));
  expect(writes).toEqual([
    ['/api/collections/7/people/dog2/suggestion', { revision: 5, targetId: 'dog4', accept: false }],
  ]);
  await user.click(await screen.findByRole('button', { name: 'Схожі тварини · 1' }));
  const close = await screen.findByRole('button', { name: 'Закрити вікно' });
  close.focus();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(writes).toHaveLength(1);
});

it.each([404, 409])('blocks stale animal decisions after %s until refresh', async (status) => {
  const { user, writes } = await openAnimalPairs(status);
  await user.click(await screen.findByRole('button', { name: 'Різні тварини' }));
  await screen.findByText(/Дані змінилися/);
  expect(screen.queryByRole('button', { name: 'Та сама тварина' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Оновити позначки' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(writes).toHaveLength(1);
});

it('removes private comparisons if access is revoked while loading photos', async () => {
  const { writes } = await openAnimalPairs(403);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText('Собака 1')).toBeNull();
  expect(writes).toHaveLength(0);
});

function groupPage(start: number, nextCursor: string | null) {
  const items = Array.from({ length: nextCursor ? 36 : 1 }, (_, i) => {
    const id = start + i;
    const assetId = `photo-${id}`;
    const memory = { ...first, id, title: `Фото ${id}`, assets: [{ ...photo, id: assetId }] };
    return { memory, assetId };
  });
  return { items, nextCursor, hasMore: !!nextCursor, totalItems: 73 };
}

async function openGroupGrid() {
  const { user } = openPeople(false, (path) =>
    Response.json(path.includes('/face-tags') ? [] : grouped),
  );
  await user.click(await screen.findByRole('button', { name: 'Знайомі' }));
  const previews = vi.mocked(api.listMemoryPreviews).mockClear();
  previews
    .mockResolvedValueOnce(groupPage(1, 'old'))
    .mockRejectedValueOnce(new ApiError(409, 'Конфлікт'));
  await user.click(await screen.findByRole('button', { name: /Собака 1/ }));
  await screen.findByText('Фото 36');
  return { user, previews, grid: document.querySelector('.all-memories-grid')! };
}

it('rebuilds an automatic group with fresh cursors when the next page conflicts', async () => {
  const { previews, grid } = await openGroupGrid();
  previews
    .mockResolvedValueOnce(groupPage(2, 'fresh'))
    .mockResolvedValueOnce(groupPage(38, 'last'))
    .mockResolvedValueOnce(groupPage(74, null));
  fireEvent.scroll(grid);
  await screen.findByText('Фото 73');
  expect(screen.queryByText('Фото 1')).toBeNull();
  expect(screen.queryByText(/Показуємо збережені спогади/)).toBeNull();
  fireEvent.scroll(grid);
  await screen.findByText('Фото 74');
  expect(screen.getAllByRole('article')).toHaveLength(73);
  expect(previews.mock.calls.map(([, , options]) => options.cursor)).toEqual([
    undefined,
    'old',
    undefined,
    'fresh',
    'last',
  ]);
  for (const [, , options] of previews.mock.calls) {
    expect(options).toMatchObject({ personId: placeholder.id, mediaType: 'IMAGE', size: 36 });
  }
});

it('advances the viewer from the same photo when a group page boundary moves', async () => {
  const { user, previews } = await openGroupGrid();
  const refreshed = groupPage(2, 'fresh');
  previews.mockResolvedValueOnce(refreshed).mockResolvedValueOnce(groupPage(38, 'last'));
  vi.mocked(api.getMemory).mockImplementation(
    async (_token, _collection, id) => refreshed.items[id - 2].memory,
  );
  await user.click(screen.getByRole('button', { name: 'Відкрити спогад Фото 36' }));
  await user.click(await screen.findByRole('button', { name: 'Наступний спогад' }));
  await screen.findByRole('dialog', { name: 'Спогад Фото 37' });
});

it('stops after one failed group refresh and keeps the original grid for retry', async () => {
  const { previews, grid } = await openGroupGrid();
  previews
    .mockResolvedValueOnce(groupPage(2, 'fresh'))
    .mockRejectedValueOnce(new ApiError(409, 'Конфлікт'));
  fireEvent.scroll(grid);
  await screen.findByText(/Показуємо збережені спогади/);
  expect(previews).toHaveBeenCalledTimes(4);
  expect(screen.getByText('Фото 1')).toBeTruthy();
  expect(screen.queryByText('Фото 37')).toBeNull();
  expect(screen.getByRole('button', { name: 'Повторити' })).toBeTruthy();
});

it('clears group photos when access is denied during cursor recovery', async () => {
  const { previews, grid } = await openGroupGrid();
  previews.mockRejectedValueOnce(new ApiError(403, 'Доступ відкликано'));
  fireEvent.scroll(grid);
  await screen.findByText('Доступ відкликано');
  expect(screen.queryByText('Фото 1')).toBeNull();
  expect(screen.queryByText(/Собака 1/)).toBeNull();
});

it('ignores an unfinished group refresh after the filter is cleared', async () => {
  const { user, previews, grid } = await openGroupGrid();
  let finish!: (page: ReturnType<typeof groupPage>) => void;
  previews.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
  await act(async () => fireEvent.scroll(grid));
  const signal = previews.mock.calls[2][3];
  await user.click(screen.getByRole('button', { name: 'Зняти фільтр' }));
  expect(signal?.aborted).toBe(true);
  await act(async () => finish(groupPage(2, 'fresh')));
  expect(previews.mock.calls.some(([, , options]) => options.cursor === 'fresh')).toBe(false);
  expect(screen.queryByText('Фото 37')).toBeNull();
});

function reviewGroup(status = 204, global = false) {
  const writes: unknown[] = [];
  const { user, fetch } = openPeople(
    false,
    (path, init) => {
      if (init.method === 'PUT') {
        writes.push([path, JSON.parse(String(init.body))]);
        return new Response(null, { status });
      }
      if (path.includes('/face-reviews')) {
        const next = path.includes('page=1');
        return Response.json({
          items: next ? [{ ...member, id: 'another' }] : [member],
          total: 2,
          hasMore: !next,
        });
      }
      return Response.json(grouped);
    },
    global,
  );
  return { user, fetch, writes };
}

it.each([true, false])(
  'lets viewers name an entire automatic group in a collection (global %s)',
  async (global) => {
    const { user, fetch, writes } = reviewGroup(204, global);
    await user.click(await screen.findByRole('button', { name: 'Знайомі' }));
    await user.click(await screen.findByRole('button', { name: /Собака 1/ }));
    expect(
      screen.queryByRole('button', {
        name: /Вибрати фото|Фото для перевірки|Вимкнути розпізнавання|Собаки/,
      }),
    ).toBeNull();
    expect(api.listMemoryPreviews).toHaveBeenLastCalledWith(
      session.accessToken,
      7,
      expect.objectContaining({ mediaType: 'IMAGE', personId: 'dog2' }),
      expect.any(AbortSignal),
    );
    await user.click(screen.getByRole('button', { name: 'Назвати групу' }));
    const input = await screen.findByLabelText('Ім’я для всієї групи');
    await user.type(input, '  Лада  ');
    await user.click(screen.getByRole('button', { name: 'Наступні фото' }));
    expect(screen.getByLabelText('Ім’я для всієї групи')).toHaveProperty('value', '  Лада  ');
    expect(
      fetch.mock.calls.some(([path]) => path.endsWith('/face-reviews?page=1&personId=dog2')),
    ).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Зберегти ім’я' }));
    await screen.findByText('Ім’я групи збережено.');
    expect(writes).toEqual([['/api/collections/7/people/dog2', { revision: 5, name: 'Лада' }]]);
  },
);

it('reviews a group across albums and confirms merging it into another compatible identity', async () => {
  vi.mocked(api.listAlbumSummaries).mockResolvedValue({
    items: [beach],
    totalItems: 1,
    page: 0,
    size: 4,
    hasMore: false,
  });
  const { user, fetch, writes } = reviewGroup();
  await user.click(await screen.findByText(beach.name));
  await user.click(await screen.findByRole('button', { name: 'Знайомі' }));
  await user.click(await screen.findByRole('button', { name: /Собака 1/ }));
  await user.click(screen.getByRole('button', { name: 'Назвати групу' }));
  const dialog = within(await screen.findByRole('dialog'));
  await user.click(await dialog.findByRole('button', { name: 'Об’єднати з іншою групою' }));
  expect(
    fetch.mock.calls.some(([path]) => path.endsWith('/face-reviews?page=0&personId=dog2')),
  ).toBe(true);
  expect(dialog.queryByRole('button', { name: /Бабуся/ })).toBeNull();
  await user.click(dialog.getByRole('button', { name: /Рекс/ }));
  expect(writes).toEqual([]);
  await user.click(dialog.getByRole('button', { name: 'Об’єднати групи' }));
  expect(writes).toEqual([['/api/collections/7/people/dog2', { revision: 5, personId: 'dog1' }]]);
});

it('allows a viewer to move just one detection and blocks another submission after a conflict', async () => {
  const { user, writes } = reviewGroup(409);
  await user.click(await screen.findByRole('button', { name: 'Знайомі' }));
  await user.click(await screen.findByRole('button', { name: /Собака 1/ }));
  await user.click(screen.getByRole('button', { name: 'Назвати групу' }));
  const dialog = within(await screen.findByRole('dialog'));
  await user.click(await dialog.findByRole('button', { name: /Змінити позначку на фото/ }));
  await user.click(dialog.getByRole('button', { name: 'Перенести до іншої групи' }));
  await user.click(dialog.getByRole('button', { name: /Рекс/ }));
  await user.click(dialog.getByRole('button', { name: 'Перенести позначку' }));
  await dialog.findByText(/Дані змінилися/);
  expect(writes).toEqual([
    [
      '/api/collections/7/faces/detection/decision',
      { action: 'CONFIRM', revision: 7, personId: pet.id, groupRevision: 5 },
    ],
  ]);
  expect(dialog.queryByRole('button', { name: 'Перенести позначку' })).toBeNull();
  await user.click(dialog.getByRole('button', { name: 'Оновити позначки' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('lets a read-only viewer dismiss a wrong detection after confirmation without changing the memory', async () => {
  const memory = { ...first, assets: [photo] };
  vi.mocked(api.getMemory).mockResolvedValue(memory);
  vi.mocked(api.listMemoryPreviews).mockResolvedValue({
    items: [{ memory, assetId: photo.id }],
    nextCursor: null,
    hasMore: false,
    totalItems: 1,
  });
  const writes: unknown[] = [];
  const { user } = openPeople(false, (path, init) => {
    if (path.endsWith('/decision')) {
      writes.push(JSON.parse(String(init.body)));
      return new Response(null, { status: 204 });
    }
    if (path.includes('/face-tags?')) return Response.json([member]);
    return Response.json(grouped);
  });
  await user.click(await screen.findByRole('button', { name: 'Знайомі' }));
  await user.click(await screen.findByRole('button', { name: 'Люди й тварини · 1' }));
  expect(api.listMemoryPreviews).toHaveBeenLastCalledWith(
    session.accessToken,
    7,
    expect.objectContaining({ mediaType: 'IMAGE', personId: 'category:both' }),
    expect.any(AbortSignal),
  );
  await user.click(await screen.findByRole('button', { name: 'Відкрити спогад Море' }));
  await user.click(await screen.findByRole('button', { name: /Змінити позначку · Собака 1/ }));
  expect(screen.queryByRole('button', { name: 'Видалити спогад' })).toBeNull();
  await user.click(await screen.findByRole('button', { name: 'Хибна позначка' }));
  expect(writes).toEqual([]);
  await user.click(screen.getByRole('button', { name: 'Видалити хибну позначку' }));
  expect(writes).toEqual([{ action: 'DISMISS', revision: 7 }]);
});

async function openAlbumMenu(mobile = false) {
  const user = userEvent.setup();
  const writes = vi
    .fn<(path: string, init: RequestInit) => Promise<Response>>()
    .mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', (path: string, init: RequestInit) =>
    path.endsWith('/albums/8') ? writes(path, init) : Promise.resolve(Response.json(people)),
  );
  await openCachedCollection(mobile);
  expect(screen.queryByRole('button', { name: 'Редагувати альбом' })).toBeNull();
  await user.click(screen.getByText(beach.name));
  await user.click(await screen.findByRole('button', { name: 'Редагувати альбом' }));
  return { user, writes };
}

it('trims an album name and preserves the draft when saving fails', async () => {
  const { user, writes } = await openAlbumMenu();
  writes.mockResolvedValueOnce(new Response(null, { status: 409 }));
  await user.keyboard('{ArrowDown}{Enter}');
  const name = await screen.findByLabelText('Назва альбому');
  expect(name).toHaveProperty('value', beach.name);
  await user.clear(name);
  await user.type(name, '   ');
  expect(screen.getByRole('button', { name: 'Зберегти' })).toHaveProperty('disabled', true);
  await user.type(name, 'Літо  {Enter}');
  await screen.findByRole('alert');
  expect(name).toHaveProperty('value', '   Літо  ');
  vi.mocked(api.listAlbumSummaries).mockResolvedValue({
    items: [{ ...beach, name: 'Літо' }],
    page: 0,
    totalItems: 1,
    size: 4,
    hasMore: false,
  });
  await user.click(screen.getByRole('button', { name: 'Зберегти' }));
  expect(writes).toHaveBeenLastCalledWith(
    '/api/collections/7/albums/8',
    expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ name: 'Літо' }) }),
  );
  await screen.findByRole('tab', { name: 'Літо', selected: true });
  expect(screen.getByRole('button', { name: /Літо/ })).toBeTruthy();
});

it('chooses an individual video preview from the mobile album grid without opening the viewer', async () => {
  const video = {
    ...photo,
    id: 'video',
    filename: 'sea.mp4',
    contentType: 'video/mp4',
    previewUrl: '/video',
  };
  const memory = { ...first, albumIds: [8], assets: [photo, video] };
  vi.mocked(api.listMemoryPreviews).mockResolvedValue({
    items: [
      { memory, assetId: photo.id },
      { memory, assetId: video.id },
      { memory: second, assetId: null },
    ],
    totalItems: 3,
    hasMore: false,
    nextCursor: null,
  });
  const { user, writes } = await openAlbumMenu(true);
  await user.click(screen.getByRole('menuitem', { name: 'Змінити обкладинку' }));
  expect(screen.queryByRole('button', { name: 'Відкрити спогад Море' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Вибрати обкладинку · Ліс' })).toHaveProperty(
    'disabled',
    true,
  );
  await user.click(screen.getByRole('button', { name: 'Скасувати' }));
  expect(writes).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Редагувати альбом' }));
  await user.click(screen.getByRole('menuitem', { name: 'Змінити обкладинку' }));
  await user.click(
    (await screen.findAllByRole('button', { name: 'Вибрати обкладинку · Море' }))[1],
  );
  expect(writes).toHaveBeenCalledWith(
    '/api/collections/7/albums/8',
    expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ coverAssetId: video.id }) }),
  );
  expect(
    screen
      .getByRole('button', { name: /Пляж/ })
      .querySelector('.album-lid img')
      ?.getAttribute('src'),
  ).toBe('/video');
  expect(api.getMemory).not.toHaveBeenCalled();
});

it('requires confirmation before deleting the album and reloads the collection', async () => {
  const { user, writes } = await openAlbumMenu();
  await user.click(screen.getByRole('menuitem', { name: 'Видалити альбом' }));
  await screen.findByText(/залишаться в інших альбомах.*Спогади без альбому/);
  expect(writes).not.toHaveBeenCalled();
  vi.mocked(api.listAlbumSummaries).mockResolvedValue({
    items: [],
    page: 0,
    totalItems: 0,
    size: 4,
    hasMore: false,
  });
  await user.click(screen.getByRole('button', { name: 'Видалити альбом' }));
  expect(writes).toHaveBeenCalledWith(
    '/api/collections/7/albums/8',
    expect.objectContaining({ method: 'DELETE' }),
  );
  await screen.findByRole('tab', { name: 'Усі спогади', selected: true });
  expect(screen.queryByText(beach.name)).toBeNull();
});

it.each([true, false])(
  'keeps edit actions out of system and view-only albums (system %s)',
  async (system) => {
    const user = userEvent.setup();
    vi.mocked(api.listCollections).mockResolvedValue([{ ...collection, canContribute: system }]);
    vi.mocked(api.listAlbumSummaries).mockResolvedValue({
      items: [{ ...beach, id: system ? 0 : 8, noAlbum: system }],
      totalItems: 1,
      size: 4,
      page: 0,
      hasMore: false,
    });
    render(<App />);
    await user.click(await screen.findByText(beach.name));
    await screen.findByRole('tab', { name: beach.name, selected: true });
    expect(screen.queryByRole('button', { name: 'Редагувати альбом' })).toBeNull();
  },
);

it.each(['rename', 'delete'])('reloads mobile pages in server order after %s', async (change) => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const user = userEvent.setup();
  let all = Array.from('АБВГДЕЄЖЗИ', (letter, i) => ({
    ...beach,
    id: i + 1,
    name: 'Альбом ' + letter,
  }));
  vi.mocked(api.listAlbumSummaries).mockImplementation(async (_token, _id, page = 0) => ({
    page,
    items: all.slice(page * 4, page * 4 + 4),
    totalItems: all.length,
    size: 4,
    hasMore: all.length > (page + 1) * 4,
  }));
  vi.spyOn(api, 'listAlbums').mockImplementation(async () => all);
  vi.stubGlobal('fetch', async (path: string) => {
    if (!path.endsWith('/albums/1')) return Response.json(people);
    const [source, ...rest] = all;
    all = change === 'delete' ? rest : [...rest, { ...source, name: 'Альбом Я' }];
    return new Response(null, { status: 204 });
  });
  render(<App />);
  await screen.findByText('Альбом Ж');
  await user.click(screen.getByText('Альбом А'));
  await user.click(screen.getByRole('button', { name: 'Редагувати альбом' }));
  if (change === 'rename') {
    await user.click(screen.getByRole('menuitem', { name: 'Змінити назву' }));
    const input = screen.getByLabelText('Назва альбому');
    await user.clear(input);
    await user.type(input, 'Альбом Я{Enter}');
    await screen.findByRole('tab', { name: 'Альбом Я' });
  } else {
    await user.click(screen.getByRole('menuitem', { name: 'Видалити альбом' }));
    await user.click(screen.getByRole('button', { name: 'Видалити альбом' }));
  }
  await screen.findByText('Альбом З');
  const grid = screen.getByLabelText('Список альбомів');
  Object.defineProperties(grid, { scrollWidth: { value: 800 }, clientWidth: { value: 400 } });
  fireEvent.scroll(grid);
  await screen.findByText('Альбом И');
  expect(
    within(grid)
      .getAllByRole('button', { name: /^Альбом / })
      .map((b) => b.title),
  ).toEqual(all.map((a) => a.name));
});

it('explains why a text-only album has no available cover', async () => {
  vi.mocked(api.listMemoryPreviews).mockResolvedValue({
    items: [{ memory: first, assetId: null }],
    totalItems: 1,
    hasMore: false,
    nextCursor: null,
  });
  const { user, writes } = await openAlbumMenu();
  await user.click(screen.getByRole('menuitem', { name: 'Змінити обкладинку' }));
  await screen.findByText('В альбомі ще немає готових фото чи відео для обкладинки.');
  await user.click(screen.getByRole('button', { name: 'Скасувати' }));
  expect(writes).not.toHaveBeenCalled();
});

it.each([false, true])(
  'opens the edit menu from the selected album page and restores focus (mobile %s)',
  async (mobile) => {
    const { user } = await openAlbumMenu(mobile);
    const trigger = screen.getByRole('button', { name: 'Редагувати альбом' });
    const card = screen.getByRole('button', { name: /Пляж/ });
    expect(trigger.closest('.album-page-editor')).toBeTruthy();
    expect(trigger.closest('[data-album-id]')).toBe(card.closest('[data-album-id]'));
    expect(card.contains(trigger)).toBe(false);
    const menu = screen.getByRole('menu', { name: 'Редагувати альбом' });
    expect(menu.closest('.albums-grid')).toBeNull();
    expect(document.activeElement).toBe(
      within(menu).getByRole('menuitem', { name: 'Змінити обкладинку' }),
    );
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(trigger);
    await user.keyboard('{Enter}');
    // Tab resumes from the pencil after the portaled menu has unmounted.
    const first = screen.getByRole('menuitem', { name: 'Змінити обкладинку' });
    expect(fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(card);
    await user.tab();
    await user.keyboard('{ArrowUp}{Enter}');
    await screen.findByRole('dialog', { name: 'Видалити альбом?' });
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(trigger);
    await user.click(screen.getByRole('button', { name: 'Усі альбоми' }));
    expect(screen.queryByRole('button', { name: 'Редагувати альбом' })).toBeNull();
  },
);

it('shows platform profile names in the account, latest feed, viewer and removed memories', async () => {
  const user = userEvent.setup();
  const owner = {
    ...session,
    subject: 'a'.repeat(64),
    role: 'MEMBER' as const,
    accessToken: '',
    displayName: 'Данило',
  };
  const author = {
    id: 2,
    role: 'MEMBER' as const,
    email: 'friend@example.org',
    subject: 'b'.repeat(64),
    displayName: 'Марія',
  };
  const memory = { ...first, createdByEmail: author.email.toUpperCase() };
  vi.mocked(api.authMode).mockResolvedValue({ mode: 'platform' });
  vi.spyOn(api, 'currentUser').mockResolvedValue(owner);
  vi.mocked(api.listUsers).mockResolvedValue([author]);
  vi.mocked(api.listLatestMemories).mockResolvedValue([memory]);
  vi.mocked(api.getMemory).mockResolvedValue(memory);
  vi.spyOn(api, 'listDeletedMemories').mockResolvedValue({
    ...trashPage(0, 1),
    items: [
      {
        ...memory,
        deletedByEmail: author.email,
        deletedAt: first.createdAt,
        purgeAt: first.createdAt,
      },
    ],
  });
  render(<App />);
  await screen.findByTitle('Марія');
  await user.click(screen.getByRole('button', { name: 'Обліковий запис' }));
  await screen.findByText('Данило');
  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: 'Відкрити спогад Море' }));
  expect((await screen.findByRole('dialog')).textContent).toContain('Марія');
  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: 'Відкрити видалені спогади' }));
  const deleted = within(await screen.findByRole('dialog'));
  await deleted.findByText('Марія');
  expect(document.body.textContent).not.toContain('@');
});

it('distinguishes same-name local users while granting by email and revoking by grant ID', async () => {
  const user = userEvent.setup();
  const local = [2, 3].map((id) => ({
    email: 'оля@site' + id + '.example.org',
    id,
    role: 'MEMBER' as const,
  }));
  const grant = { id: 34, userEmail: local[0].email, role: null, permission: 'VIEW' as const };
  vi.mocked(api.listCollections).mockResolvedValue([
    { ...collection, canManage: true, accessList: [grant] },
  ]);
  vi.mocked(api.listUsers).mockResolvedValue(local);
  vi.spyOn(api, 'grantUserAccess').mockResolvedValue({ ...grant, userEmail: local[1].email });
  vi.spyOn(api, 'revokeAccess').mockResolvedValue(undefined);
  render(<App />);
  const button = await screen.findByRole('button', { name: 'Доступ до колекції' });
  await user.click(button);
  const picker = await screen.findByRole('combobox', { name: 'Користувач' });
  expect(screen.getByRole('dialog').textContent).not.toContain('@');
  await user.selectOptions(picker, '№2 · оля');
  expect(screen.getByRole('button', { name: 'Додати користувача' })).toHaveProperty(
    'disabled',
    true,
  );
  await user.selectOptions(picker, '№3 · оля');
  await user.click(screen.getByRole('button', { name: 'Додати користувача' }));
  expect(api.grantUserAccess).toHaveBeenCalledWith(
    session.accessToken,
    collection.id,
    local[1].email,
    'VIEW',
  );
  await user.click(button);
  await user.click(screen.getByRole('button', { name: 'Видалити' }));
  expect(screen.getByRole('dialog').textContent).toContain('№2 · оля');
  await user.click(screen.getByRole('button', { name: 'Так, прибрати' }));
  expect(api.revokeAccess).toHaveBeenCalledWith(session.accessToken, collection.id, grant.id);
});

it('shows names for eligible users and existing grants with duplicate profile labels', async () => {
  const user = userEvent.setup();
  const contacts = ['a', 'b'].map((letter, i) => ({
    email: letter + '@example.org',
    subject: letter.repeat(64),
    id: i + 1,
    role: 'MEMBER' as const,
    displayName: 'Олена',
  }));
  vi.mocked(api.authMode).mockResolvedValue({ mode: 'platform' });
  vi.spyOn(api, 'currentUser').mockResolvedValue({
    ...session,
    role: 'MEMBER',
    accessToken: '',
    subject: 'c'.repeat(64),
    displayName: 'Мирон',
  });
  vi.mocked(api.listUsers).mockResolvedValue(contacts);
  vi.spyOn(api, 'listEligibleUsers').mockResolvedValue(
    contacts.map((contact) => ({ ...contact, name: contact.displayName })),
  );
  const grant = {
    id: 1,
    userEmail: 'old@example.org',
    userSubject: contacts[0].subject,
    role: null,
    permission: 'VIEW' as const,
  };
  vi.mocked(api.listCollections).mockResolvedValue([
    { ...collection, canManage: true, accessList: [grant] },
  ]);
  vi.spyOn(api, 'grantUserAccess').mockResolvedValue(grant);
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Доступ до колекції' }));
  const picker = await screen.findByRole('combobox', { name: 'Користувач' });
  await within(picker).findByRole('option', { name: '№2 · Олена' });
  expect(screen.getByText('№1 · Олена', { selector: 'strong' })).toBeTruthy();
  expect(screen.getByRole('dialog').textContent).not.toContain('@');
  await user.selectOptions(picker, '№2 · Олена');
  await user.click(screen.getByRole('button', { name: 'Додати користувача' }));
  expect(api.grantUserAccess).toHaveBeenCalledWith('', collection.id, contacts[1].subject, 'VIEW');
});

it('lists local users by name and keeps email as the admin creation input', async () => {
  window.history.replaceState(null, '', '/admin');
  localStorage.setItem('gugum-session', JSON.stringify({ ...session, role: 'OWNER' }));
  vi.mocked(api.listUsers).mockResolvedValue([{ id: 1, role: 'OWNER', email: session.email }]);
  vi.spyOn(api, 'createMember').mockResolvedValue({
    id: 2,
    email: 'other@example.org',
    temporaryPassword: 'one-time',
    role: 'MEMBER',
  });
  render(<App />);
  const user = userEvent.setup();
  await screen.findByText('family');
  await user.type(screen.getByLabelText('Електронна пошта'), 'other@example.org');
  await user.click(screen.getByRole('button', { name: 'Створити користувача' }));
  expect(api.createMember).toHaveBeenCalledWith(session.accessToken, 'other@example.org');
  expect(await screen.findAllByText('other')).toHaveLength(2);
  expect(document.body.textContent).not.toContain('@');
});

it('reloads a new local member on opening access and ignores an older directory response', async () => {
  const user = userEvent.setup();
  const member = { id: 2, email: 'new@example.org', role: 'MEMBER' as const };
  let finish!: (users: (typeof member)[]) => void;
  vi.mocked(api.listCollections).mockResolvedValue([{ ...collection, canManage: true }]);
  vi.mocked(api.listUsers)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValue([member]);
  vi.spyOn(api, 'grantUserAccess').mockResolvedValue({
    id: 1,
    role: null,
    userEmail: member.email,
    permission: 'VIEW',
  });
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Доступ до колекції' }));
  const picker = await screen.findByRole('combobox', { name: 'Користувач' });
  await user.selectOptions(picker, 'new');
  await act(async () => finish([]));
  expect(picker).toHaveProperty('value', '2');
  await user.click(screen.getByRole('button', { name: 'Додати користувача' }));
  expect(api.grantUserAccess).toHaveBeenCalledWith(
    session.accessToken,
    collection.id,
    member.email,
    'VIEW',
  );
});

it('recovers from an unavailable directory and keeps the selected recipient on transient failure', async () => {
  const user = userEvent.setup();
  const member = { id: 2, email: 'petro@example.org', role: 'MEMBER' as const };
  vi.mocked(api.listCollections).mockResolvedValue([{ ...collection, canManage: true }]);
  vi.mocked(api.listUsers).mockRejectedValue(new ApiError(503, 'Помилка'));
  render(<App />);
  const open = await screen.findByRole('button', { name: 'Доступ до колекції' });
  await user.click(open);
  const picker = await screen.findByRole('combobox', { name: 'Користувач' });
  vi.mocked(api.listUsers).mockResolvedValueOnce([member]);
  await user.click(await screen.findByRole('button', { name: 'Повторити' }));
  await user.selectOptions(picker, 'petro');
  await user.click(screen.getByRole('button', { name: 'Готово' }));
  await user.click(open);
  await screen.findByText(/Не вдалося оновити список користувачів/);
  expect(screen.getByRole('combobox', { name: 'Користувач' })).toHaveProperty('value', '2');
});

it('marks role grants in both the access list and confirmation', async () => {
  const user = userEvent.setup();
  vi.mocked(api.listCollections).mockResolvedValue([
    {
      ...collection,
      canManage: true,
      accessList: [{ id: 3, userEmail: null, permission: 'VIEW', role: 'MEMBER' }],
    },
  ]);
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Доступ до колекції' }));
  expect(screen.getByRole('dialog').textContent).toContain('Роль «Усі учасники»');
  await user.click(screen.getByRole('button', { name: 'Видалити' }));
  expect(screen.getByRole('dialog').textContent).toContain('для ролі «Усі учасники»');
});
