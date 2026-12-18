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
export function formatAccount(email: string) {
  const alias = /^member-([0-9a-f]{16})@gugum\.invalid$/.exec(email);
  return alias ? `Користувач ${alias[1]}` : email;
}
