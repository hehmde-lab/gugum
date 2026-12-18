import type { useEligibleUsers } from './useEligibleUsers';

export function PlatformUserPicker({
  accessSubject,
  setAccessSubject,
  eligibleUsers,
  directoryError,
  currentSubject,
  accountName,
}: ReturnType<typeof useEligibleUsers> & {
  currentSubject?: string;
  accountName: (email: string, subject: string) => string;
}) {
  return (
    <>
      <p className="muted">
        {directoryError
          ? 'Не вдалося завантажити користувачів платформи.'
          : 'Оберіть користувача, який уже увійшов до Gugum.'}
      </p>
      <label>
        Користувач
        <select
          value={accessSubject}
          onChange={(event) => setAccessSubject(event.target.value)}
          required
        >
          <option value="">Оберіть користувача</option>
          {eligibleUsers
            .filter((user) => user.subject !== currentSubject)
            .map((user) => (
              <option key={user.subject} value={user.subject}>
                {accountName(user.email, user.subject)}
              </option>
            ))}
        </select>
      </label>
    </>
  );
}
