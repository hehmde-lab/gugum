function dateFormatter(options: Intl.DateTimeFormatOptions) {
  const local = new Intl.DateTimeFormat('uk-UA', options);
  const wallClock = new Intl.DateTimeFormat('uk-UA', { ...options, timeZone: 'UTC' });
  return (value: string, unzoned = false) => (unzoned ? wallClock : local).format(new Date(value));
}

export const formatDate = dateFormatter({ dateStyle: 'medium', timeStyle: 'short' });
export const formatMonthYear = dateFormatter({ month: 'long', year: 'numeric' });
export const formatCardDate = dateFormatter({ day: 'numeric', month: 'short', year: 'numeric' });

// UTC is only a storage convention for camera times without a recorded offset.
export const captureDateTime = (value: string, unzoned: boolean) =>
  unzoned ? value.replace(/Z$/, '') : value;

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
