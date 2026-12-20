import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { SyncAction } from './SyncAction';
import { call } from './transport';

vi.mock('./transport', () => ({ call: vi.fn() }));

const state = {
  localId: 'this',
  collectionId: 10,
  albums: [
    { id: 0, name: 'Спогади без альбому' },
    { id: 3, name: 'Камера' },
  ],
  installations: [{ id: 'this', label: 'Телефон' }],
  assignments: [
    {
      id: 'photos',
      installationId: 'this',
      revision: 3,
      label: 'Знімки',
      albumId: 3,
      enabled: true,
      pending: 2,
    },
  ],
};
const bridge = vi.mocked(call);
afterEach(() => {
  cleanup();
  bridge.mockReset();
});

async function open(list = state) {
  bridge.mockImplementation(async (op) => {
    if (op === 'sync.available') return true;
    if (op === 'sync.list') return list;
    if (op === 'sync.pick') return { label: 'Папка', sourceId: 'picked' };
    return null;
  });
  const user = userEvent.setup();
  render(<SyncAction collectionId={10} onRefresh={vi.fn()} />);
  await user.click(await screen.findByRole('button', { name: 'Синхронізація' }));
  return user;
}

it('hides unsupported actions and rejects a stale account response', async () => {
  bridge.mockResolvedValue(false);
  const hidden = render(<SyncAction collectionId={10} onRefresh={vi.fn()} />);
  await waitFor(() => expect(bridge).toHaveBeenCalledWith('sync.available'));
  expect(screen.queryByRole('button')).toBeNull();
  hidden.unmount();
  await open({ ...state, collectionId: 99 });
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByText('Знімки')).toBeNull();
});

it('defaults to new files on Wi-Fi and requires confirmation', async () => {
  const user = await open();
  await user.click(await screen.findByText('Додати папку'));
  expect(screen.queryByText('Спогади без альбому')).toBeNull();
  expect(
    (screen.getByRole('checkbox', { name: 'Лише через Wi-Fi' }) as HTMLInputElement).checked,
  ).toBe(true);
  expect(
    (screen.getByRole('checkbox', { name: 'Додати також наявні фото' }) as HTMLInputElement)
      .checked,
  ).toBe(false);
  await user.type(screen.getByLabelText('Назва альбому'), 'Дача');
  await user.click(screen.getByText('Скасувати'));
  expect(bridge.mock.calls.some(([op]) => op === 'sync.confirm')).toBe(false);
  await user.click(await screen.findByText('Додати папку'));
  await user.selectOptions(screen.getByLabelText('Альбом'), '3');
  await user.click(screen.getByText('Увімкнути синхронізацію'));
  expect(bridge).toHaveBeenCalledWith('sync.confirm', {
    sourceId: 'picked',
    albumId: 3,
    wifi: true,
    existing: false,
  });
});

it('displays measured counts, pauses by revision and confirms disconnect', async () => {
  const user = await open();
  expect(await screen.findByText('У черзі: 2')).toBeTruthy();
  await user.click(screen.getByText('Призупинити'));
  expect(bridge).toHaveBeenCalledWith('sync.toggle', { id: 'photos', revision: 3, enabled: false });
  await user.click(screen.getByText('Від’єднати папку'));
  expect(bridge.mock.calls.some(([op]) => op === 'sync.disconnect')).toBe(false);
  await user.click(screen.getByText('Від’єднати'));
  expect(bridge).toHaveBeenCalledWith('sync.disconnect', { id: 'photos', revision: 3 });
});
