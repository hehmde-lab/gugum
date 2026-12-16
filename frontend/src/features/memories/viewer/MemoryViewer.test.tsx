import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { Memory } from '../../../api';
import { MemoryViewer, type ViewerProps } from './MemoryViewer';

const first: Memory = {
  id: 1,
  title: 'Море',
  description: 'Ми разом',
  createdAt: '2026-04-01',
  createdByEmail: 'member@example.org',
  albumIds: [8],
  assets: [
    {
      id: 'a',
      filename: 'sea.jpg',
      sizeBytes: 500,
      contentType: 'image/jpeg',
      status: 'READY',
      viewUrl: '/original',
      previewUrl: '/small',
      previewStatus: 'READY',
      downloadUrl: null,
      viewUrlExpiresAt: null,
      previewUrlExpiresAt: null,
    },
  ],
};
const second = { ...first, id: 2, title: 'Родина', description: 'Усі вдома' };

function viewerProps(): ViewerProps {
  return {
    memory: first,
    memories: [first, second],
    sourceAlbum: 'Літо',
    position: { current: 1, total: 2 },
    canEdit: false,
    canDelete: false,
    onClose: vi.fn(),
    onDownload: vi.fn(),
    onDelete: vi.fn(),
    onUpdate: vi.fn(),
    onOriginalLoaded: vi.fn(),
    onSelectMemory: vi.fn(),
    onRefreshAsset: vi.fn(),
  };
}
afterEach(cleanup);

it('keeps album position and media while switching between full display and the card', async () => {
  const user = userEvent.setup();
  const props = viewerProps();
  const { rerender } = render(<MemoryViewer {...props} />);
  const image = screen.getByRole('img', { name: 'sea.jpg' });
  await user.click(screen.getByRole('button', { name: 'На весь екран' }));
  expect(screen.getByRole('img', { name: 'sea.jpg' })).toBe(image);
  expect(screen.queryByRole('heading')).toBeNull();
  expect(screen.getByText('Літо')).toBeTruthy();
  expect(screen.getByLabelText('Спогад 1 з 2')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Наступний спогад' }));
  expect(props.onSelectMemory).toHaveBeenCalledWith(second, second.assets[0]);
  rerender(<MemoryViewer {...props} memory={second} position={{ current: 2, total: 2 }} />);
  expect(screen.getByLabelText('Спогад 2 з 2')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Повернути деталі спогаду' }));
  expect(screen.getByRole('heading', { name: second.title })).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Видалити спогад' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Зберегти sea.jpg' }));
  expect(props.onDownload).toHaveBeenCalledWith(second, second.assets[0]);
  await user.keyboard('{Escape}');
  expect(props.onClose).toHaveBeenCalledTimes(1);
});

it('retains a rejected note while expanding but clears it for the next memory', async () => {
  const user = userEvent.setup();
  const props = {
    ...viewerProps(),
    canEdit: true,
    onUpdate: vi.fn().mockRejectedValue(new Error('Не збережено')),
  };
  const { rerender } = render(<MemoryViewer {...props} />);
  const note = () => screen.getByRole('textbox', { name: 'Опис спогаду' });
  await user.type(note(), '!');
  await user.click(screen.getByRole('button', { name: 'На весь екран' }));
  expect(props.onUpdate).toHaveBeenCalledWith(first.title, 'Ми разом!');
  await user.click(screen.getByRole('button', { name: 'Повернути деталі спогаду' }));
  expect(note()).toHaveProperty('value', 'Ми разом!');
  expect(screen.getByText('Не збережено')).toBeTruthy();
  rerender(<MemoryViewer {...props} memory={second} />);
  expect(note()).toHaveProperty('value', second.description);
  expect(screen.queryByText('Не збережено')).toBeNull();
});

it('shows the note without a blank media panel or expansion controls for a text-only memory', () => {
  render(<MemoryViewer {...viewerProps()} memory={{ ...first, assets: [] }} />);
  expect(screen.getByText('Ми разом')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'На весь екран' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Зберегти/ })).toBeNull();
});
