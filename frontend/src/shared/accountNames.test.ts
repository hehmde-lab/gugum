import { expect, it } from 'vitest';
import { accountNames } from './accountNames';
import { formatAccount } from './format';

const session = { email: 'family@example.org', role: 'MEMBER' as const, accessToken: 'local' };

it('uses profile labels with a stable local part or reserved fallback on older data', () => {
  expect(formatAccount('login@example.org', '  Єва  ')).toBe('Єва');
  for (const stale of [
    undefined,
    null,
    '',
    'name@example.org',
    'bad\u202ename',
    'bad\u0001name',
    'name,'.repeat(4),
    'Я'.repeat(256),
  ])
    expect(formatAccount('login@example.org', stale)).toBe('login');
  expect(formatAccount('member-abc1234567890000@gugum.invalid')).toBe(
    'Користувач abc1234567890000',
  );
  expect(formatAccount('unknown@legacy')).toBe('Невідомий користувач');
});
it('distinguishes equivalent names and accounts that mimic generated labels', () => {
  const users = ['Олена', ' оЛеНа ', '№2 · Олена', 'Єва', 'Єва'].map((displayName, i) => ({
    ...session,
    email: 'member' + i + '@example.org',
    displayName,
    id: i + 2,
  }));
  const name = accountNames(users, session);
  expect(name('MEMBER0@example.org')).toBe('№2 · Олена');
  expect(new Set(users.map((user) => name(user.email))).size).toBe(users.length);
  expect(name('member2@example.org')).toBe('№4 · №2 · Олена');
});
it('uses the grant subject even when recorded contact data is out of date', () => {
  const eligible = ['a', 'b'].map((letter) => ({
    email: letter + '@example.org',
    subject: letter.repeat(56) + '12345678',
    name: 'Надія',
  }));
  const name = accountNames([], session, eligible);
  const labels = eligible.map((entry) => name('previous@example.org', entry.subject));
  expect(labels[0]).not.toBe(labels[1]);
  expect(labels.every((label) => label.includes('Надія') && !label.includes('@'))).toBe(true);
});
