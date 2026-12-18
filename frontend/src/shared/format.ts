export const formatDate = (value: string) =>
  new Intl.DateTimeFormat('uk-UA', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
export const formatMonthYear = (value: string) =>
  new Intl.DateTimeFormat('uk-UA', { month: 'long', year: 'numeric' }).format(new Date(value));

const sizeUnits = ['Б', 'КБ', 'МБ', 'ГБ'];
const sizeNumber = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 1 });

export function formatSize(bytes: number) {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < sizeUnits.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${sizeNumber.format(value)} ${sizeUnits[unit]}`;
}

// The platform stores this reserved alias for accounts without a contact email.
export function formatAccount(email: string, displayName?: string | null) {
  const name = typeof displayName === 'string' ? displayName.trim() : '';
  if (
    name &&
    name.length <= 255 &&
    /[\p{L}\p{N}]/u.test(name) &&
    !/[@,\uFFFD\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(name.normalize('NFKC'))
  )
    return name;
  if (email.trim().toLowerCase() === 'unknown@legacy') return 'Невідомий користувач';
  const alias = /^member-([0-9a-f]{16})@gugum\.invalid$/i.exec(email.trim());
  if (alias) return 'Користувач ' + alias[1];
  return (
    email
      .split('@')[0]
      .replace(/[\p{Cc}\p{Cf}]/gu, '')
      .trim() || 'Користувач'
  );
}
