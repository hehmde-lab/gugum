import { useEffect, useRef, useState } from 'react';
import { Collection } from '../../api';
import { useIsMobile } from '../../shared/useIsMobile';

export function CollectionSlider({
  collections,
  selectedCollectionId,
  onSelect,
}: {
  collections: Collection[];
  selectedCollectionId?: number;
  onSelect: (collectionId: number) => void;
}) {
  const listRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const sliderDrag = useRef<{ pointerId: number; startPosition: number; startScroll: number }>();
  const [scrollProgress, setScrollProgress] = useState(0);
  const isMobile = useIsMobile();
  const thumbHeightPercent = 35;
  const showsSlider = collections.length > (isMobile ? 4 : 2);

  const updateScrollProgress = () => {
    const list = listRef.current;
    if (!list) return;
    const maxScroll = isMobile
      ? list.scrollWidth - list.clientWidth
      : list.scrollHeight - list.clientHeight;
    const scrollPosition = isMobile ? list.scrollLeft : list.scrollTop;
    setScrollProgress(
      maxScroll > 0
        ? Math.min(
            (scrollPosition / maxScroll) * (100 - thumbHeightPercent),
            100 - thumbHeightPercent,
          )
        : 0,
    );
  };

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const handleWheel = (event: WheelEvent) => {
      const canScroll = isMobile
        ? list.scrollWidth > list.clientWidth
        : list.scrollHeight > list.clientHeight;
      if (!canScroll) return;
      event.preventDefault();
      list.scrollBy(
        isMobile
          ? { left: event.deltaY, behavior: 'auto' }
          : { top: event.deltaY, behavior: 'auto' },
      );
    };
    list.addEventListener('wheel', handleWheel, { passive: false });
    return () => list.removeEventListener('wheel', handleWheel);
  }, [isMobile]);

  const beginSliderDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const list = listRef.current;
    if (!event.isPrimary || !list) return;
    event.preventDefault();
    sliderDrag.current = {
      pointerId: event.pointerId,
      startPosition: isMobile ? event.clientX : event.clientY,
      startScroll: isMobile ? list.scrollLeft : list.scrollTop,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveSliderDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = sliderDrag.current;
    const list = listRef.current;
    const track = trackRef.current;
    const thumb = thumbRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !list || !track || !thumb) return;
    const trackBounds = track.getBoundingClientRect();
    const thumbBounds = thumb.getBoundingClientRect();
    const trackTravel = isMobile
      ? trackBounds.width - thumbBounds.width
      : trackBounds.height - thumbBounds.height;
    const maxScroll = isMobile
      ? list.scrollWidth - list.clientWidth
      : list.scrollHeight - list.clientHeight;
    const position = isMobile ? event.clientX : event.clientY;
    if (trackTravel > 0 && maxScroll > 0)
      list.scrollTo(
        isMobile
          ? {
              left: drag.startScroll + ((position - drag.startPosition) / trackTravel) * maxScroll,
              behavior: 'auto',
            }
          : {
              top: drag.startScroll + ((position - drag.startPosition) / trackTravel) * maxScroll,
              behavior: 'auto',
            },
      );
  };
  const endSliderDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (sliderDrag.current?.pointerId !== event.pointerId) return;
    sliderDrag.current = undefined;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <div className={showsSlider ? 'collection-list-window' : 'collection-list-window no-slider'}>
      <nav
        ref={listRef}
        className="collection-list"
        aria-label="Список колекцій"
        onScroll={updateScrollProgress}
      >
        {collections.map((collection) => (
          <button
            key={collection.id}
            className={
              collection.id === selectedCollectionId
                ? 'collection-item selected'
                : 'collection-item'
            }
            onClick={() => onSelect(collection.id)}
          >
            <strong>{collection.name}</strong>
            <small>
              {collection.global ? 'Сімейна' : collection.canManage ? 'Ваша' : 'Надано доступ'}
            </small>
          </button>
        ))}
      </nav>
      {showsSlider && (
        <div
          className="collection-slider"
          aria-label="Гортання колекцій"
          onPointerDown={beginSliderDrag}
          onPointerMove={moveSliderDrag}
          onPointerUp={endSliderDrag}
          onPointerCancel={endSliderDrag}
        >
          <div className="collection-scroll-track" ref={trackRef}>
            <div
              className="collection-scroll-thumb"
              ref={thumbRef}
              style={
                isMobile
                  ? { left: `${scrollProgress}%`, width: `${thumbHeightPercent}%` }
                  : { top: `${scrollProgress}%`, height: `${thumbHeightPercent}%` }
              }
            />
          </div>
        </div>
      )}
    </div>
  );
}
