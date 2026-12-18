// Some browsers leave File.type empty for phone media on desktop systems.
const byExtension = new Map([
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['png', 'image/png'],
  ['webp', 'image/webp'],
  ['gif', 'image/gif'],
  ['avif', 'image/avif'],
  ['heic', 'image/heic'],
  ['heif', 'image/heif'],
  ['mp4', 'video/mp4'],
  ['m4v', 'video/mp4'],
  ['mov', 'video/quicktime'],
  ['webm', 'video/webm'],
]);

export function mediaType(file: File) {
  if (file.type) return file.type;
  const suffix = file.name.match(/\.([a-z0-9]+)$/i)?.[1];
  return (suffix && byExtension.get(suffix.toLowerCase())) || 'application/octet-stream';
}
