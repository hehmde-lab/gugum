import { createContext, useContext, useMemo } from 'react';
import type { EligibleUser, Session, User } from '../api';
import { formatAccount } from './format';

type Account = {
  email: string;
  subject?: string | null;
  displayName?: string | null;
  id?: number;
};
type AccountName = (email: string, subject?: string | null) => string;

const canonical = (email: string) => email.trim().toLowerCase();
const normalizedLabel = (label: string) => canonical(label.normalize('NFKC')).replace(/\s+/gu, ' ');
const accountKey = (email: string, subject?: string | null) =>
  subject ? 'subject:' + subject : 'email:' + canonical(email);

// Creators are recorded by canonical email. Grants use the platform subject when available.
export function accountNames(
  users: User[],
  session: Session,
  eligible: EligibleUser[] = [],
): AccountName {
  const accounts = new Map<string, Account>();
  function add({ email, subject, displayName, id }: Account) {
    const key = accountKey(email, subject);
    const existing = accounts.get(key);
    accounts.set(key, {
      email,
      subject,
      id: id ?? existing?.id,
      displayName: displayName ?? existing?.displayName,
    });
  }
  add(session);
  users.forEach(add);
  eligible.forEach((user) => add({ ...user, displayName: user.name }));

  const labels = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const [key, account] of accounts) {
    const name = formatAccount(account.email, account.displayName);
    labels.set(key, name);
    const normalized = normalizedLabel(name);
    counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
  }
  const byEmail = new Map<string, string>();
  for (const [key, account] of accounts) {
    const base = labels.get(key) ?? formatAccount(account.email);
    const normalized = normalizedLabel(base);
    // Reserve generated prefixes and keep them visible even when a picker truncates long names.
    const needsNumber = (counts.get(normalized) ?? 0) > 1 || /^no\S+ · /u.test(normalized);
    let label = base;
    if (needsNumber && account.id !== undefined) label = '№' + account.id + ' · ' + base;
    else if (needsNumber && account.subject) {
      // A just-eligible account may not be in the workspace directory yet.
      const subject = account.subject;
      let length = 8;
      while (
        length < subject.length &&
        [...accounts.values()].some(
          (other) =>
            other.subject &&
            other.subject !== subject &&
            other.subject.slice(-length) === subject.slice(-length),
        )
      )
        length++;
      label = '№…' + subject.slice(-length) + ' · ' + base;
    }
    labels.set(key, label);
    byEmail.set(canonical(account.email), label);
  }
  return (email, subject) =>
    (subject ? labels.get(accountKey(email, subject)) : byEmail.get(canonical(email))) ??
    formatAccount(email);
}

export const AccountNames = createContext<AccountName>((email) => formatAccount(email));
export function useAccountName() {
  return useContext(AccountNames);
}

export function useAccountNames(users: User[], session: Session, eligible?: EligibleUser[]) {
  return useMemo(() => accountNames(users, session, eligible), [users, session, eligible]);
}
