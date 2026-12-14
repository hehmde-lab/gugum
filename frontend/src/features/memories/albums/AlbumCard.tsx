import { useState } from 'react';
import { Album, AlbumSummary } from '../../../api';

export function AlbumCard({
  album,
  selected,
  allSelected,
  onOpen,
}: {
  album: AlbumSummary;
  selected: boolean;
  allSelected: boolean;
  onOpen: () => void;
}) {
  const [receivingDrop, setReceivingDrop] = useState(false);
  const isNoAlbum = album.noAlbum;
  const previews = album.previews;
  const primary = previews.find((asset) => asset.contentType.startsWith('image/')) ?? previews[0];
  return (
    <button
      type="button"
      data-album-id={album.id}
      className={`${selected || allSelected ? 'album-card selected-album' : 'album-card'}${isNoAlbum ? ' no-album-card' : ''} drop-target${receivingDrop ? ' receiving-drop' : ''}`}
      onClick={onOpen}
      aria-pressed={selected || allSelected}
      onDragEnter={(event) => {
        event.preventDefault();
        setReceivingDrop(true);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setReceivingDrop(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setReceivingDrop(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setReceivingDrop(false);
        window.dispatchEvent(new CustomEvent<Album>('gugum-album-drop', { detail: album }));
      }}
    >
      <div className="album-cover">
        <span className="album-folder-tab" aria-hidden="true">
          {isNoAlbum ? 'БЕЗ АЛЬБОМУ' : 'АЛЬБОМ'}
        </span>
        <div className="album-primary">
          {primary?.viewUrl ? (
            <img src={primary.viewUrl} alt="" loading="lazy" decoding="async" />
          ) : (
            <span>Без медіа</span>
          )}
        </div>
        <div className="album-strip">
          {previews.slice(1, 5).map((asset) => (
            <span key={asset.assetId}>
              {asset.viewUrl && <img src={asset.viewUrl} alt="" loading="lazy" decoding="async" />}
            </span>
          ))}
        </div>
        <span className="album-memory-count">{album.activeMemoryCount}</span>
        {isNoAlbum && <span className="no-album-badge">Вільні спогади</span>}
        <span className="album-letter-slot" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M4 7.5h16v10H4z" />
            <path d="m4 8 8 6 8-6" />
            <path d="M12 14v5" />
          </svg>
          <span>Відпустіть листа тут</span>
        </span>
      </div>
      <div className="album-text">
        <strong>{album.name}</strong>
        <small>Добірка спогадів</small>
        {selected && <span className="selected-album-label">Переглядаєте цей альбом</span>}
      </div>
    </button>
  );
}
