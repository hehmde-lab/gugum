import type { AlbumEditor } from './useAlbumEditor';
import { AlbumEditMenu } from './AlbumEditor';
import { useEffect, useState } from 'react';
import { Album, AlbumSummary } from '../../../api';

export function AlbumCard({
  editor,
  album,
  selected,
  allSelected,
  onOpen,
}: {
  editor: AlbumEditor;
  album: AlbumSummary;
  selected: boolean;
  allSelected: boolean;
  onOpen: () => void;
}) {
  const [receivingDrop, setReceivingDrop] = useState(false);
  useEffect(() => {
    if (!receivingDrop) return;
    // Escape can end a drag without a final dragleave on the album.
    const reset = () => setReceivingDrop(false);
    window.addEventListener('gugum-memory-drag-end', reset);
    return () => window.removeEventListener('gugum-memory-drag-end', reset);
  }, [receivingDrop]);
  const isNoAlbum = album.noAlbum;
  const previews = album.previews.filter((asset) => asset.viewUrl);
  const [primary, ...inside] = previews;
  return (
    <div
      className="album-item"
      data-album-id={album.id}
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
      <button
        type="button"
        className={`album-card${selected ? ' selected-album' : ''}${isNoAlbum ? ' no-album-card' : ''}${receivingDrop ? ' receiving-drop' : ''}`}
        title={album.name}
        onClick={onOpen}
        aria-pressed={selected || allSelected}
      >
        <span className="album-cover" aria-hidden="true">
          <span className="album-pages">
            {inside.slice(0, 2).map((asset) => (
              <img
                key={asset.assetId}
                src={asset.viewUrl ?? undefined}
                alt=""
                loading="lazy"
                decoding="async"
              />
            ))}
          </span>
          <span className="album-lid">
            {primary?.viewUrl ? (
              <span className="album-print">
                <img src={primary.viewUrl} alt="" loading="lazy" decoding="async" />
              </span>
            ) : (
              <svg viewBox="0 0 48 40" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M5 4h38v24l-8 8H5zM35 36v-8h8M5 28l11-12 10 10 6-6 8 8" />
                <circle cx="28" cy="12" r="3" />
              </svg>
            )}
          </span>
          <span className="album-letter-slot" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M4 7.5h16v10H4z" />
              <path d="m4 8 8 6 8-6" />
              <path d="M12 14v5" />
            </svg>
            <span>Відпустіть листа тут</span>
          </span>
        </span>
        <span className="album-text">
          {(selected || allSelected) && (
            <svg aria-hidden="true" viewBox="0 0 16 16">
              <path d="m2 8 4 4 8-9" />
            </svg>
          )}
          <strong>{album.name}</strong>
          <small>{album.activeMemoryCount}</small>
        </span>
      </button>
      {selected && editor.editable?.id === album.id && <AlbumEditMenu editor={editor} />}
    </div>
  );
}
