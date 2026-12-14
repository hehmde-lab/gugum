import type { Collection, User } from '../../api';
function permissionCovers(existing: 'VIEW' | 'CONTRIBUTE', requested: 'VIEW' | 'CONTRIBUTE') {
  return existing === 'CONTRIBUTE' || existing === requested;
}

export function accessRules({
  selected,
  users,
  platform,
  accessEmail,
  accessSubject,
  accessPermission,
  role,
}: {
  selected?: Collection;
  users: User[];
  platform: boolean;
  accessEmail: string;
  accessSubject: string;
  accessPermission: 'VIEW' | 'CONTRIBUTE';
  role: 'OWNER' | 'MEMBER';
}) {
  const normalizedAccessEmail = accessEmail.trim().toLowerCase();
  const selectedAccessUser = users.find(
    (user) => !platform && user.email.toLowerCase() === normalizedAccessEmail,
  );
  const directAccess = selected?.accessList.find((grant) =>
    platform
      ? !!accessSubject && grant.userSubject === accessSubject
      : grant.userEmail?.toLowerCase() === normalizedAccessEmail,
  );
  const roleAccessCoveringUser =
    !platform &&
    selectedAccessUser &&
    selected?.accessList.find(
      (grant) =>
        grant.role === selectedAccessUser.role &&
        permissionCovers(grant.permission, accessPermission),
    );
  const userAccessBlockReason = !(platform ? accessSubject : normalizedAccessEmail)
    ? undefined
    : selected?.global
      ? 'Усі авторизовані користувачі вже мають перегляд і додавання у сімейній колекції.'
      : directAccess
        ? 'Для цього користувача вже є окремий запис доступу.'
        : !platform &&
            selectedAccessUser &&
            selected?.createdByEmail.toLowerCase() === normalizedAccessEmail
          ? 'Власник колекції вже має повний доступ.'
          : roleAccessCoveringUser
            ? `Доступ цього користувача вже покриває роль «${selectedAccessUser?.role === 'OWNER' ? 'Власник' : 'Учасник'}».`
            : undefined;
  const existingRoleAccess = selected?.accessList.find((grant) => grant.role === role);
  const roleAccessBlockReason = selected?.global
    ? 'Усі авторизовані користувачі вже мають доступ до сімейної колекції.'
    : existingRoleAccess
      ? 'Для цієї ролі вже налаштовано доступ.'
      : undefined;
  return { userAccessBlockReason, roleAccessBlockReason };
}
