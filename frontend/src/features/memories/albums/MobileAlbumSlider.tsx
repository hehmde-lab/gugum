import type { AlbumEditor } from './useAlbumEditor';
import { useEffect, useRef, useState } from 'react';
import { AlbumSummary } from '../../../api';
import { desktopAlbumsPerPage } from '../useBrowseCache';
import { AlbumCard } from './AlbumCard';

export function MobileAlbumSlider({
  editor,
  albums,
  selectedAlbumId,
  allSelected,
  hasMore,
  loadingMore,
  loadError,
  onNearEnd,
  onRetry,
  onOpen,
}: {
  editor: AlbumEditor;
  albums: AlbumSummary[];
  selectedAlbumId?: number;
  allSelected: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  loadError?: string;
  onNearEnd: () => void;
  onRetry: () => void;
  onOpen: (albumId: number) => void;
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const sliderDrag = useRef<{ pointerId: number; startX: number; startScrollLeft: number }>();
  const [scrollProgress, setScrollProgress] = useState(0);
  const thumbWidthPercent = 35;
  const showsSlider = albums.length > 4 || hasMore || loadingMore;

  const updateScrollProgress = () => {
    const grid = gridRef.current;
    if (!grid) return;
    const maxScroll = grid.scrollWidth - grid.clientWidth;
    setScrollProgress(
      maxScroll > 0
        ? Math.min(
            (grid.scrollLeft / maxScroll) * (100 - thumbWidthPercent),
            100 - thumbWidthPercent,
          )
        : 0,
    );
    if (
      hasMore &&
      !loadingMore &&
      !loadError &&
      maxScroll > 0 &&
      maxScroll - grid.scrollLeft <= grid.clientWidth
    )
      onNearEnd();
  };

  useEffect(() => {
    if (
      albums.length > desktopAlbumsPerPage ||
      albums.length === 0 ||
      !hasMore ||
      loadingMore ||
      loadError
    )
      return;
    const frame = requestAnimationFrame(() => {
      onNearEnd();
    });
    return () => cancelAnimationFrame(frame);
  }, [albums.length, hasMore, loadError, loadingMore, onNearEnd]);

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const handleWheel = (event: WheelEvent) => {
      if (grid.scrollWidth <= grid.clientWidth) return;
      event.preventDefault();
      grid.scrollBy({ left: event.deltaY, behavior: 'auto' });
    };
    grid.addEventListener('wheel', handleWheel, { passive: false });
    return () => grid.removeEventListener('wheel', handleWheel);
  }, []);

  const beginSliderDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const grid = gridRef.current;
    if (!event.isPrimary || !grid) return;
    event.preventDefault();
    sliderDrag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startScrollLeft: grid.scrollLeft,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveSliderDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = sliderDrag.current;
    const grid = gridRef.current;
    const track = trackRef.current;
    const thumb = thumbRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !grid || !track || !thumb) return;
    const trackTravel = track.getBoundingClientRect().width - thumb.getBoundingClientRect().width;
    const maxScroll = grid.scrollWidth - grid.clientWidth;
    if (trackTravel > 0 && maxScroll > 0)
      grid.scrollTo({
        left: drag.startScrollLeft + ((event.clientX - drag.startX) / trackTravel) * maxScroll,
        behavior: 'auto',
      });
  };
  const endSliderDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (sliderDrag.current?.pointerId !== event.pointerId) return;
    sliderDrag.current = undefined;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <div className={showsSlider ? 'album-list-window' : 'album-list-window no-slider'}>
      <div
        className="albums-grid album-list"
        ref={gridRef}
        aria-label="Список альбомів"
        onScroll={updateScrollProgress}
      >
        {albums.map((album) => (
          <AlbumCard
            editor={editor}
            key={album.id}
            album={album}
            selected={album.id === selectedAlbumId}
            allSelected={allSelected}
            onOpen={() => onOpen(album.id)}
          />
        ))}
        {loadingMore &&
          Array.from({ length: 4 }, (_, index) => (
            <span
              className="album-loading-placeholder"
              key={`loading-${index}`}
              aria-hidden="true"
            />
          ))}
        {loadError && (
          <div className="album-feed-retry">
            <span>{loadError}</span>
            <button type="button" onClick={onRetry}>
              Повторити
            </button>
          </div>
        )}
      </div>
      {showsSlider && (
        <div
          className="album-slider"
          aria-label="Гортання альбомів"
          onPointerDown={beginSliderDrag}
          onPointerMove={moveSliderDrag}
          onPointerUp={endSliderDrag}
          onPointerCancel={endSliderDrag}
        >
          <div className="album-scroll-track" ref={trackRef}>
            <div
              className="album-scroll-thumb"
              ref={thumbRef}
              style={{ left: `${scrollProgress}%`, width: `${thumbWidthPercent}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
