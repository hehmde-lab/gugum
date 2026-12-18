import { formatAccount } from '../../shared/format';
import type { useEligibleUsers } from './useEligibleUsers';

export function PlatformUserPicker({
  accessSubject,
  setAccessSubject,
  eligibleUsers,
  directoryError,
  currentSubject,
}: ReturnType<typeof useEligibleUsers> & { currentSubject?: string }) {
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
                {user.name && `${user.name} · `}
                {formatAccount(user.email)}
              </option>
            ))}
        </select>
      </label>
    </>
  );
}
