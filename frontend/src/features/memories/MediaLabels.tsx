import { Asset } from '../../api';

export function MediaTypeIndicator({ asset }: { asset?: Asset }) {
  if (!asset) return null;
  const isImage = asset.contentType.startsWith('image/');
  const label = isImage
    ? 'Зображення'
    : asset.contentType.startsWith('video/')
      ? 'Відео'
      : 'Медіафайл';
  return (
    <span className="media-type-indicator" role="img" aria-label={label} title={label}>
      {isImage ? (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
          <circle cx="8.5" cy="9" r="1.5" />
          <path d="m5.5 17 4.7-4.6 3.1 3 2.3-2.2 2.8 3.8" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="13" height="14" rx="2" />
          <path d="m16 10 4.5-2.5v9L16 14" />
          <path d="m8.5 9 4 3-4 3z" />
        </svg>
      )}
    </span>
  );
}

export function VideoPlayOverlay({ asset }: { asset?: Asset }) {
  if (
    !asset ||
    asset.status !== 'READY' ||
    !asset.previewUrl ||
    !asset.contentType.startsWith('video/')
  )
    return null;
  return (
    <span className="video-play-overlay" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path d="m9 7 7 5-7 5z" />
      </svg>
    </span>
  );
}
