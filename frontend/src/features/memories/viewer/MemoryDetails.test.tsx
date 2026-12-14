import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryDetails } from './MemoryDetails';

afterEach(cleanup);

it('preserves a draft while accepting refreshed untouched fields for the same memory', async () => {
  const memory = {
    id: 1,
    title: 'Море',
    description: 'До ранку',
    assets: [],
    albumIds: [0],
    createdByEmail: 'user@example.org',
    createdAt: '2026-02-02',
  };
  const onUpdate = vi.fn().mockResolvedValue(undefined);
  const user = userEvent.setup();
  const { rerender } = render(<MemoryDetails memory={memory} canEdit onUpdate={onUpdate} />);
  const title = screen.getByRole('textbox', { name: 'Назва спогаду' });
  await user.clear(title);
  await user.type(title, 'Хвилі');
  rerender(
    <MemoryDetails
      memory={{ ...memory, title: 'Берег', description: 'Сонце' }}
      canEdit
      onUpdate={onUpdate}
    />,
  );
  expect(title).toHaveProperty('value', 'Хвилі');
  expect(screen.getByRole('textbox', { name: 'Опис спогаду' })).toHaveProperty('value', 'Сонце');
  expect(onUpdate).not.toHaveBeenCalled();
  await user.tab();
  expect(onUpdate).toHaveBeenCalledWith('Хвилі', 'Сонце');
});
