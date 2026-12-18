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

it('removes deleted content on a delayed downgrade to view-only access', async () => {
  const finish = await delayCollectionRefresh();
  vi.spyOn(api, 'listDeletedMemories').mockResolvedValue([
    {
      ...first,
      title: 'Видалений кадр',
      deletedByEmail: session.email,
      deletedAt: first.createdAt,
      purgeAt: first.createdAt,
    },
  ]);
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

function openPeople(owner: boolean, request: (path: string, init: RequestInit) => Response) {
  const user = userEvent.setup();
  vi.mocked(api.listCollections).mockResolvedValue([
    { ...collection, canManage: owner, canContribute: owner },
  ]);
  sessionStorage.setItem(
    'gugum-navigation',
    JSON.stringify({
      email: session.email,
      collectionId: 7,
      memoryView: 'ALL',
      mediaTypeFilter: 'VIDEO',
    }),
  );
  const fetch = vi.fn(async (path: string, init: RequestInit) => request(path, init));
  vi.stubGlobal('fetch', fetch);
  render(<App />);
  return { user, fetch };
}

it('keeps person filters in memory, collapses with the keyboard and hides whole-memory actions', async () => {
  const { user } = openPeople(false, () => Response.json(people));
  vi.mocked(api.listMemoryPreviews).mockResolvedValue({
    items: [{ memory: first, assetId: null }],
    totalItems: 1,
    hasMore: false,
    nextCursor: null,
  });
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
  const toggle = screen.getByRole('button', { name: 'Люди й тварини' });
  toggle.focus();
  await user.keyboard('{Enter}');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('group', { name: 'Фільтр за іменем' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Зняти фільтр' }));
  expect(document.activeElement).toBe(toggle);
  expect(screen.getByRole('button', { name: 'Тип медіа · Відео' })).toBeTruthy();
  await user.keyboard(' ');
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
});

it('queues only explicitly selected photos and retains selection after a conflict', async () => {
  const submissions: unknown[] = [];
  const { user } = openPeople(true, (path, init) => {
    if (path.endsWith('/people'))
      return Response.json({ ...people, enabled: false, people: [], pending: 0 });
    if (path.endsWith('/face-scans')) {
      submissions.push(JSON.parse(String(init.body)));
      return new Response(null, { status: submissions.length === 1 ? 409 : 204 });
    }
    return Response.json({
      generation: 4,
      items: [
        { ...samplePhoto, revision: 8, resultRevision: 5, status: 'AVAILABLE' },
        { ...samplePhoto, assetId: 'asset-2', revision: 12, status: 'AVAILABLE' },
      ],
      hasMore: false,
    });
  });
  await user.click(await screen.findByRole('button', { name: 'Вибрати фото' }));
  const submit = await screen.findByRole('button', { name: /Увімкнути й додати/ });
  expect(screen.getByText(/Адміністратор може запустити перевірку раніше/)).toBeTruthy();
  expect(submit).toHaveProperty('disabled', true);
  await user.click(screen.getByRole('button', { name: /Фото 1 Вибрати/ }));
  expect(submit).toHaveProperty('disabled', true);
  await user.click(screen.getByRole('checkbox', { name: /Дозволяю розпізнавати людей і тварин/ }));
  await user.click(submit);
  expect(await screen.findByRole('alert')).toHaveProperty(
    'textContent',
    expect.stringContaining('Дані змінилися'),
  );
  expect(submissions).toEqual([
    {
      generation: 4,
      enable: true,
      detectPeopleAndAnimals: true,
      assets: [
        {
          assetId: 'asset-1',
          revision: 8,
          includeExcluded: false,
          rescan: false,
          resultRevision: 5,
        },
      ],
    },
  ]);
  await user.click(submit);
  expect(await screen.findByText('У черзі на перевірку · 1 фото')).toBeTruthy();
});

function matchDetails(suggestion: typeof grandma | null) {
  return {
    suggestion,
    level: suggestion ? 'STRONG' : 'UNKNOWN',
    candidates: suggestion ? [{ person: suggestion, rank: 1, level: 'STRONG' }] : [],
  };
}

it('reviews one highlighted face at a time, confirms an existing person and separately confirms erasure', async () => {
  const decisions: unknown[] = [];
  let disabled = false;
  const { user } = openPeople(true, (path, init) => {
    if (path.endsWith('/people')) return Response.json(people);
    if (path.endsWith('/faces/first/decision')) {
      decisions.push(JSON.parse(String(init.body)));
      return new Response(null, { status: 204 });
    }
    if (path.endsWith('/face-recognition')) {
      disabled = init.method === 'DELETE';
      return new Response(null, { status: 204 });
    }
    return Response.json({
      items: decisions.length
        ? []
        : [
            {
              ...samplePhoto,
              category: 'person',
              hasFace: true,
              id: 'first',
              revision: 7,
              ...matchDetails(grandma),
              person: null,
            },
          ],
      hasMore: false,
    });
  });
  await user.click(await screen.findByRole('button', { name: /Перевірити підказки/ }));
  await screen.findByText('Це Бабуся Олена?');
  expect(screen.getByText('Сильний збіг')).toBeTruthy();
  expect(screen.getByText(/Схожий одяг або забарвлення/)).toBeTruthy();
  expect(decisions).toEqual([]);
  await user.click(screen.getByRole('button', { name: 'Підтвердити' }));
  await user.click(await screen.findByRole('button', { name: 'Готово' }));
  expect(decisions).toEqual([{ revision: 7, action: 'CONFIRM', personId: 'person-1' }]);
  await user.click(screen.getByRole('button', { name: 'Вимкнути розпізнавання' }));
  expect(disabled).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Вимкнути й видалити дані розпізнавання' }));
  expect(disabled).toBe(true);
});

it('clears private names after access is revoked and never requests suggestions in the global collection', async () => {
  let denied = false;
  const { user } = openPeople(false, () =>
    denied ? new Response(null, { status: 403 }) : Response.json(people),
  );
  await screen.findByRole('button', { name: /Бабуся Олена/ });
  denied = true;
  await user.click(screen.getByRole('button', { name: 'Оновити видимі дані' }));
  expect(screen.queryByText('Бабуся Олена')).toBeNull();
  cleanup();
  vi.mocked(api.listCollections).mockResolvedValue([
    { ...collection, global: true, canManage: true },
  ]);
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  render(<App />);
  await screen.findByRole('tab', { name: /Усі спогади/ });
  expect(request).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Люди й тварини' })).toBeNull();
});

it('rejects a candidate before entering another name and only submits a trimmed new label', async () => {
  const writes: unknown[] = [];
  const { user } = openPeople(true, (path, init) => {
    if (path.endsWith('/people')) return Response.json(people);
    if (path.endsWith('/decision')) {
      writes.push(JSON.parse(String(init.body)));
      return new Response(null, { status: 204 });
    }
    return Response.json({
      items:
        writes.length === 2
          ? []
          : [
              {
                ...samplePhoto,
                id: 'candidate',
                category: 'person',
                hasFace: true,
                revision: 7 + writes.length,
                ...matchDetails(writes.length ? null : grandma),
                person: null,
              },
            ],
      hasMore: false,
    });
  });
  await user.click(await screen.findByRole('button', { name: /Перевірити підказки/ }));
  await user.click(await screen.findByRole('button', { name: 'Відхилити збіг' }));
  const name = await screen.findByRole('textbox', { name: /Нове ім’я/ });
  await user.type(name, '  ');
  expect(screen.getByRole('button', { name: 'Зберегти позначку' })).toHaveProperty(
    'disabled',
    true,
  );
  await user.type(name, 'Євгенія  ');
  await user.click(screen.getByRole('button', { name: 'Зберегти позначку' }));
  await screen.findByRole('button', { name: 'Готово' });
  expect(writes).toEqual([
    { action: 'REJECT', personId: grandma.id, revision: 7 },
    { action: 'NAME', revision: 8, name: 'Євгенія' },
  ]);
});

it('clears portraits, person filter and grid when a detail request reveals a revoked grant', async () => {
  vi.mocked(api.listMemoryPreviews).mockResolvedValue({
    items: [{ memory: first, assetId: null }],
    totalItems: 1,
    hasMore: false,
    nextCursor: null,
  });
  const { user } = openPeople(false, () => Response.json(people));
  await user.click(await screen.findByRole('button', { name: /Бабуся Олена/ }));
  await screen.findByText('Бабуся Олена · 1 фото');
  const denied = new ApiError(403, 'Доступ відкликано');
  vi.mocked(api.getMemory).mockRejectedValue(denied);
  vi.mocked(api.listMemoryPreviews).mockRejectedValue(denied);
  await user.click(await screen.findByRole('button', { name: 'Відкрити спогад Море' }));
  await screen.findByText('Доступ відкликано');
  expect(screen.queryByRole('region', { name: 'Люди й тварини на фото' })).toBeNull();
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

it.each([true, false])(
  'filters mixed photos independently of confirmed names (owner %s)',
  async (owner) => {
    const { user, fetch } = openPeople(owner, (path) =>
      Response.json(path.endsWith('/people') ? withPet : { items: [], hasMore: false, total: 0 }),
    );
    const group = await screen.findByRole('group', { name: 'Автоматичні категорії' });
    await user.click(within(group).getByRole('button', { name: 'Люди й тварини · 1' }));
    expect(api.listMemoryPreviews).toHaveBeenLastCalledWith(
      session.accessToken,
      7,
      expect.objectContaining({ mediaType: 'IMAGE', personId: 'category:both' }),
      expect.any(AbortSignal),
    );
    expect(screen.queryByRole('button', { name: 'Забути ім’я' })).toBeNull();
    expect(fetch.mock.calls.some(([path]) => path.includes('/face-reviews'))).toBe(false);
    if (!owner)
      expect(
        screen.queryByRole('button', { name: /Фото для перевірки|Перевірити підказки/ }),
      ).toBeNull();
    await user.click(screen.getByRole('button', { name: /Рекс/ }));
    expect(fetch.mock.calls.some(([path]) => path.includes('/face-reviews'))).toBe(owner);
    expect(Boolean(screen.queryByRole('region', { name: 'Можливі збіги' }))).toBe(owner);
    expect(api.listMemoryPreviews).toHaveBeenLastCalledWith(
      session.accessToken,
      7,
      expect.objectContaining({ mediaType: 'IMAGE', personId: 'dog1' }),
      expect.any(AbortSignal),
    );
  },
);

function reviewDog(suggestion: typeof pet | null) {
  const writes: unknown[] = [];
  const { user } = openPeople(true, (path, init) => {
    if (path.endsWith('/people')) return Response.json(withPet);
    if (path.endsWith('/decision')) {
      writes.push(JSON.parse(String(init.body)));
      return new Response(null, { status: 204 });
    }
    return Response.json({
      items: writes.length ? [] : [{ ...dog, ...matchDetails(suggestion) }],
      hasMore: false,
    });
  });
  return { user, writes };
}

it('warns of appearance-based errors before confirming a pet suggestion', async () => {
  const { user, writes } = reviewDog(pet);
  await user.click(await screen.findByRole('button', { name: /Перевірити підказки/ }));
  await screen.findByText('Це Рекс?');
  expect(screen.getByText(/Схожий одяг або забарвлення/)).toBeTruthy();
  expect(writes).toHaveLength(0);
  await user.click(screen.getByRole('button', { name: 'Підтвердити' }));
  await screen.findByRole('button', { name: 'Готово' });
  expect(writes).toEqual([{ revision: 7, action: 'CONFIRM', personId: 'dog1' }]);
});

it('offers same-species names and confirms removal of an incorrect detection', async () => {
  const { user, writes } = reviewDog(null);
  await user.click(await screen.findByRole('button', { name: /Перевірити підказки/ }));
  const group = await screen.findByRole('group', { name: 'Підтверджені імена в цій категорії' });
  expect(screen.getByText('Збігів не знайдено')).toBeTruthy();
  expect(within(group).queryByText(grandma.name)).toBeNull();
  expect(within(group).getByRole('button', { name: /Рекс/ })).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Хибна позначка' }));
  expect(writes).toHaveLength(0);
  await user.click(screen.getByRole('button', { name: 'Видалити хибну позначку' }));
  await screen.findByRole('button', { name: 'Готово' });
  expect(writes).toEqual([{ revision: 7, action: 'DISMISS' }]);
});

it('requires separate confirmation before clearing existing labels to rescan', async () => {
  const writes: unknown[] = [];
  const { user } = openPeople(true, (path, init) => {
    if (path.endsWith('/people')) return Response.json(withPet);
    if (path.endsWith('/face-scans')) {
      writes.push(JSON.parse(String(init.body)));
      return new Response(null, { status: 204 });
    }
    return Response.json({
      generation: 4,
      items: [{ ...samplePhoto, status: 'DONE', revision: 9, resultRevision: 47 }],
      hasMore: false,
    });
  });
  await user.click(await screen.findByRole('button', { name: 'Фото для перевірки' }));
  await user.click(await screen.findByRole('button', { name: /Фото 1 Перевірити знову/ }));
  await user.click(screen.getByRole('checkbox', { name: /Дозволяю розпізнавати людей і тварин/ }));
  await user.click(screen.getByRole('button', { name: /Переглянути зміни/ }));
  expect(writes).toHaveLength(0);
  await user.click(screen.getByRole('button', { name: 'Видалити позначки й повторити перевірку' }));
  await screen.findByText('У черзі на перевірку · 1 фото');
  expect(writes).toEqual([
    {
      generation: 4,
      enable: false,
      detectPeopleAndAnimals: true,
      assets: [
        {
          assetId: 'asset-1',
          revision: 9,
          includeExcluded: false,
          rescan: true,
          resultRevision: 47,
        },
      ],
    },
  ]);
});

it('resets consent when previously excluded photos are added to the selection', async () => {
  const writes: unknown[] = [];
  const { user } = openPeople(true, (path, init) => {
    if (path.endsWith('/people')) return Response.json(withPet);
    if (path.endsWith('/face-scans')) {
      writes.push(JSON.parse(String(init.body)));
      return new Response(null, { status: 204 });
    }
    return Response.json({
      generation: 4,
      items: [
        { ...samplePhoto, status: 'AVAILABLE', revision: 6, resultRevision: 23 },
        {
          ...samplePhoto,
          assetId: 'excluded',
          status: 'EXCLUDED',
          revision: 7,
          resultRevision: 23,
        },
      ],
      hasMore: false,
    });
  });
  await user.click(await screen.findByRole('button', { name: 'Фото для перевірки' }));
  const consent = await screen.findByRole('checkbox', { name: /Дозволяю розпізнавати/ });
  const submit = screen.getByRole('button', { name: /Додати до черги/ });
  expect(consent).toHaveProperty('disabled', true);
  expect(screen.getByText(/Позначки без імен і рамки.*Через 30 днів/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: /Фото 1 Вибрати/ }));
  await user.click(consent);
  expect(submit).toHaveProperty('disabled', false);
  await user.click(screen.getByRole('button', { name: /Фото 2 Включити знову/ }));
  expect(screen.getByText(/раніше виключені фото/)).toBeTruthy();
  expect(consent).toHaveProperty('checked', false);
  expect(submit).toHaveProperty('disabled', true);
  await user.click(submit);
  expect(writes).toHaveLength(0);
  await user.click(consent);
  await user.click(submit);
  await screen.findByText('У черзі на перевірку · 2 фото');
  expect(writes).toEqual([
    expect.objectContaining({
      assets: [
        expect.objectContaining({ assetId: 'asset-1', includeExcluded: false }),
        expect.objectContaining({ assetId: 'excluded', includeExcluded: true }),
      ],
    }),
  ]);
});

it('shows category and named labels for a viewer with only minimal photo tags', async () => {
  const memory = { ...first, assets: [photo] };
  vi.mocked(api.getMemory).mockResolvedValue(memory);
  vi.mocked(api.listMemoryPreviews).mockResolvedValue({
    items: [{ memory, assetId: photo.id }],
    nextCursor: null,
    hasMore: false,
    totalItems: 1,
  });
  const { user } = openPeople(false, (path) => {
    if (path.endsWith('/people')) return Response.json(withPet);
    if (path.endsWith('/face-tags?assetId=' + photo.id))
      return Response.json([
        { id: 'category:dog', category: 'dog', person: null },
        { id: grandma.id, category: 'person', person: { id: grandma.id, name: grandma.name } },
      ]);
    return new Response(null, { status: 403 });
  });
  await user.click(await screen.findByRole('button', { name: 'Люди й тварини · 1' }));
  await user.click(await screen.findByRole('button', { name: 'Відкрити спогад Море' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Спогад Море' }));
  expect(await dialog.findByText('Собака · автоматично')).toBeTruthy();
  expect(dialog.getByText(grandma.name)).toBeTruthy();
  expect(dialog.queryByRole('button', { name: /Змінити позначку/ })).toBeNull();
});

const otherDog = { ...pet, id: 'dog2', name: 'Барс' };
const twoDogs = { ...withPet, people: [pet, otherDog] };
const uncertainDog = {
  ...dog,
  level: 'UNCERTAIN',
  candidates: [
    { person: otherDog, level: 'UNCERTAIN', rank: 1 },
    { person: pet, level: 'UNCERTAIN', rank: 2 },
  ],
};

it('rejects one uncertain match and requires another choice even if one option remains', async () => {
  const decisions: unknown[] = [];
  const { user } = openPeople(true, (path, init) => {
    if (path.endsWith('/people')) return Response.json(twoDogs);
    if (path.endsWith('/decision')) {
      decisions.push(JSON.parse(String(init.body)));
      return new Response(null, { status: 204 });
    }
    const item = {
      ...uncertainDog,
      revision: 7 + decisions.length,
      candidates: uncertainDog.candidates.slice(decisions.length),
    };
    return Response.json({ items: decisions.length === 2 ? [] : [item], hasMore: false, total: 1 });
  });
  await user.click(await screen.findByRole('button', { name: /Перевірити підказки/ }));
  const dialog = within(await screen.findByRole('dialog'));
  const confirm = await dialog.findByRole('button', { name: 'Підтвердити' });
  const reject = dialog.getByRole('button', { name: 'Відхилити збіг' });
  expect(confirm).toHaveProperty('disabled', true);
  expect(reject).toHaveProperty('disabled', true);
  const firstMatch = dialog.getByRole('button', { name: /Барс/ });
  firstMatch.focus();
  await user.keyboard('{Enter}');
  expect(dialog.getByText('Це Барс?')).toBeTruthy();
  expect(decisions).toHaveLength(0);
  await user.click(reject);
  const remaining = await dialog.findByRole('button', { name: /Рекс/ });
  expect(dialog.queryByRole('button', { name: /Барс/ })).toBeNull();
  expect(dialog.getByRole('button', { name: 'Підтвердити' })).toHaveProperty('disabled', true);
  await user.click(remaining);
  await user.click(dialog.getByRole('button', { name: 'Підтвердити' }));
  await dialog.findByRole('button', { name: 'Готово' });
  expect(decisions).toEqual([
    { revision: 7, action: 'REJECT', personId: 'dog2' },
    { revision: 8, action: 'CONFIRM', personId: 'dog1' },
  ]);
});

it('shows possible matches separately and requires a manual choice for a lower-ranked gallery match', async () => {
  const decisions: unknown[] = [];
  const { user, fetch } = openPeople(true, (path, init) => {
    if (path.endsWith('/people')) return Response.json(twoDogs);
    if (path.endsWith('/decision')) {
      decisions.push(JSON.parse(String(init.body)));
      return new Response(null, { status: 204 });
    }
    const items = [
      { ...dog, id: 'strong', ...matchDetails(pet) },
      {
        ...uncertainDog,
        level: 'STRONG',
        candidates: [
          { ...uncertainDog.candidates[0], level: 'STRONG' },
          uncertainDog.candidates[1],
        ],
      },
    ].slice(0, 2 - decisions.length);
    return Response.json({ items, hasMore: false, total: items.length });
  });
  await user.click(await screen.findByRole('button', { name: /Рекс/ }));
  expect(
    fetch.mock.calls.some(([path]) => path.endsWith('/face-reviews?page=0&personId=dog1')),
  ).toBe(true);
  const gallery = within(await screen.findByRole('region', { name: 'Можливі збіги' }));
  await gallery.findByRole('heading', { name: 'Можливі збіги · 2' });
  expect(gallery.getByRole('button', { name: /Сильний збіг/ })).toBeTruthy();
  expect(screen.getByText('Підтверджені фото')).toBeTruthy();
  await user.click(gallery.getByRole('button', { name: /Непевний збіг/ }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Перевірити збіг' }));
  await dialog.findByText(/Галерея «Рекс» · варіант № 2/);
  expect(dialog.getByRole('button', { name: 'Підтвердити' })).toHaveProperty('disabled', true);
  await user.click(dialog.getByRole('button', { name: /Рекс.*Відкрита галерея/ }));
  expect(dialog.getByText('Це Рекс?')).toBeTruthy();
  await user.click(dialog.getByRole('button', { name: 'Підтвердити' }));
  expect(decisions).toEqual([{ revision: 7, action: 'CONFIRM', personId: 'dog1' }]);
  await gallery.findByRole('heading', { name: 'Можливі збіги · 1' });
  expect(gallery.queryByRole('button', { name: /Непевний збіг/ })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Зняти фільтр' }));
  expect(screen.queryByRole('region', { name: 'Можливі збіги' })).toBeNull();
});

function staleGallery() {
  let item = { ...dog, ...matchDetails(pet) };
  let available = true;
  let stale = false;
  const writes: unknown[] = [];
  const { user } = openPeople(true, (path, init) => {
    if (path.endsWith('/people')) return Response.json(withPet);
    if (path.endsWith('/decision')) {
      writes.push(JSON.parse(String(init.body)));
      if (stale) {
        stale = false;
        item = { ...item, revision: item.revision + 1 };
        return new Response(null, { status: 409 });
      }
      available = false;
      return new Response(null, { status: 204 });
    }
    return Response.json({
      items: available ? [item] : [],
      total: available ? 1 : 0,
      hasMore: false,
    });
  });
  return {
    user,
    writes,
    expire: () => {
      available = false;
    },
    conflict: () => {
      stale = true;
    },
  };
}

it('refreshes expired gallery matches without a collection revision change', async () => {
  const { user, expire } = staleGallery();
  await user.click(await screen.findByRole('button', { name: /Рекс/ }));
  await screen.findByRole('heading', { name: 'Можливі збіги · 1' });
  expire();
  await user.click(screen.getByRole('button', { name: 'Оновити видимі дані' }));
  await screen.findByRole('heading', { name: 'Можливі збіги · 0' });
  expect(screen.queryByRole('button', { name: /Сильний збіг/ })).toBeNull();
});

it('refreshes the open gallery when the general queue rejects a same-revision match', async () => {
  const { user, writes } = staleGallery();
  await user.click(await screen.findByRole('button', { name: /Рекс/ }));
  await screen.findByRole('heading', { name: 'Можливі збіги · 1' });
  await user.click(screen.getByRole('button', { name: /Перевірити підказки/ }));
  await user.click(await screen.findByRole('button', { name: 'Відхилити збіг' }));
  await screen.findByRole('button', { name: 'Готово' });
  await user.keyboard('{Escape}');
  await screen.findByRole('heading', { name: 'Можливі збіги · 0' });
  expect(writes).toEqual([{ action: 'REJECT', revision: 7, personId: pet.id }]);
});

it('reloads a conflicted match before another decision can be submitted', async () => {
  const { user, writes, conflict } = staleGallery();
  await user.click(await screen.findByRole('button', { name: /Рекс/ }));
  await user.click(await screen.findByRole('button', { name: /Сильний збіг/ }));
  conflict();
  await user.click(await screen.findByRole('button', { name: 'Підтвердити' }));
  await screen.findByRole('alert');
  expect(screen.queryByRole('button', { name: 'Підтвердити' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Оновити позначки' }));
  await user.click(await screen.findByRole('button', { name: /Сильний збіг/ }));
  await user.click(await screen.findByRole('button', { name: 'Підтвердити' }));
  await screen.findByRole('heading', { name: 'Можливі збіги · 0' });
  expect(writes).toEqual([
    { action: 'CONFIRM', revision: 7, personId: pet.id },
    { action: 'CONFIRM', revision: 8, personId: pet.id },
  ]);
});

it('warns about all pending and uncertain matches and collateral tag removal before forgetting a name', async () => {
  const { user } = staleGallery();
  await user.click(await screen.findByRole('button', { name: /Рекс/ }));
  await user.click(screen.getByRole('button', { name: 'Забути ім’я' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Забути ім’я?' }));
  expect(
    dialog.getByText(
      /всієї колекції.*«Рекс».*всі непідтверджені збіги.*непевні.*позначки інших людей і тварин/,
    ),
  ).toBeTruthy();
});
