export const formatDate = (value: string) =>
  new Intl.DateTimeFormat('uk-UA', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
export const formatMonthYear = (value: string) =>
  new Intl.DateTimeFormat('uk-UA', { month: 'long', year: 'numeric' }).format(new Date(value));
export const formatSize = (bytes: number) =>
  `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} МБ`;
