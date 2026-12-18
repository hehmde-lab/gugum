import { useCallback, useEffect, useRef, useState } from 'react';
import { Asset, Memory } from '../../../api';
import type { AlbumEditor } from '../albums/useAlbumEditor';
import { MemoryPreview } from './MemoryPreview';
import { formatMonthYear } from '../../../shared/format';

export function MemoryGrid({
  items,
  onOpen,
  coverEditor,
  onDownload,
  canDelete,
  onDelete,
  selectedMemoryIds,
  onToggleSelection,
  onDragMemory,
  hasMore,
  loadingMore,
  loadError,
  onNearEnd,
  onRetry,
}: {
  coverEditor?: AlbumEditor;
  items: { memory: Memory; asset?: Asset }[];
  onOpen: (memory: Memory, asset?: Asset) => void;
  onDownload: (memory: Memory, asset: Asset) => void;
  canDelete: boolean;
  onDelete: (memory: Memory) => void;
  selectedMemoryIds: Set<number>;
  onToggleSelection?: (memoryId: number, asset?: Asset) => void;
  onDragMemory?: (memory: Memory) => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  loadError?: string;
  onNearEnd?: () => void;
  onRetry?: () => void;
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);
  const dragStart = useRef<{ pointerId: number; x: number; y: number } | undefined>(undefined);
  const sliderDrag = useRef<number | undefined>(undefined);
  const didSwipe = useRef(false);
  const sliderHideTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [sliderVisible, setSliderVisible] = useState(false);
  const [visiblePeriod, setVisiblePeriod] = useState('');
  const [sliderMetrics, setSliderMetrics] = useState({ progress: 0, thumbSize: 1 });

  const revealSlider = useCallback(() => {
    setSliderVisible(true);
    if (sliderHideTimeout.current) clearTimeout(sliderHideTimeout.current);
    sliderHideTimeout.current = setTimeout(() => setSliderVisible(false), 1600);
  }, []);

  useEffect(
    () => () => {
      if (sliderHideTimeout.current) clearTimeout(sliderHideTimeout.current);
    },
    [],
  );

  const scrollByPage = useCallback(
    (direction: number, behavior: ScrollBehavior = 'smooth') => {
      const grid = gridRef.current;
      if (!grid) return;
      const nextScrollTop = Math.max(
        0,
        Math.min(
          grid.scrollTop + grid.clientHeight * direction,
          grid.scrollHeight - grid.clientHeight,
        ),
      );
      if (nextScrollTop === grid.scrollTop) return;
      revealSlider();
      grid.scrollTo({ top: nextScrollTop, behavior });
    },
    [revealSlider],
  );

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;

    const handleWheelEvent = (event: WheelEvent) => {
      if (event.ctrlKey || !event.deltaY) return;
      const atEnd = grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 1;
      if (event.deltaY > 0 ? atEnd : grid.scrollTop <= 0) return;
      event.preventDefault();
      const direction = event.deltaY > 0 ? 1 : -1;
      scrollByPage(direction, 'auto');
    };

    grid.addEventListener('wheel', handleWheelEvent, { passive: false });
    return () => grid.removeEventListener('wheel', handleWheelEvent);
  }, [scrollByPage]);

  const updateVisiblePeriod = () => {
    const grid = gridRef.current;
    if (!grid) return;
    const gridTop = grid.getBoundingClientRect().top;
    const visibleMemory = Array.from(
      grid.querySelectorAll<HTMLElement>('[data-memory-created-at]'),
    ).find((memory) => memory.getBoundingClientRect().bottom > gridTop + 4);
    if (visibleMemory?.dataset.memoryCreatedAt)
      setVisiblePeriod(
        formatMonthYear(
          visibleMemory.dataset.memoryCreatedAt,
          visibleMemory.dataset.memoryUnzoned === 'true',
        ),
      );
  };

  const updateSliderMetrics = () => {
    const grid = gridRef.current;
    if (!grid) return;
    const maximumScrollTop = Math.max(0, grid.scrollHeight - grid.clientHeight);
    const thumbSize =
      maximumScrollTop === 0 ? 1 : Math.max(0.12, grid.clientHeight / grid.scrollHeight);
    const progress = maximumScrollTop === 0 ? 0 : grid.scrollTop / maximumScrollTop;
    setSliderMetrics((current) =>
      Math.abs(current.progress - progress) < 0.001 &&
      Math.abs(current.thumbSize - thumbSize) < 0.001
        ? current
        : { progress, thumbSize },
    );
  };

  const scrollToSliderPosition = (clientY: number) => {
    const grid = gridRef.current;
    const slider = sliderRef.current;
    if (!grid || !slider) return;
    const maximumScrollTop = Math.max(0, grid.scrollHeight - grid.clientHeight);
    if (maximumScrollTop === 0) return;
    const bounds = slider.getBoundingClientRect();
    const progress = Math.max(0, Math.min(1, (clientY - bounds.top) / bounds.height));
    grid.scrollTo({ top: progress * maximumScrollTop, behavior: 'auto' });
  };

  useEffect(() => {
    updateVisiblePeriod();
    updateSliderMetrics();
  }, [items]);

  const handleGridScroll = () => {
    const grid = gridRef.current;
    if (!grid) return;
    revealSlider();
    updateVisiblePeriod();
    updateSliderMetrics();
    if (
      hasMore &&
      !loadingMore &&
      !loadError &&
      grid.scrollHeight - grid.scrollTop - grid.clientHeight <= grid.clientHeight
    )
      onNearEnd?.();
  };
  return (
    <div
      className="memory-grid-window"
      onPointerDown={(event) => {
        if (!event.isPrimary) return;
        didSwipe.current = false;
        dragStart.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
      }}
      onPointerUp={(event) => {
        const start = dragStart.current;
        dragStart.current = undefined;
        if (!start || start.pointerId !== event.pointerId) return;
        const horizontalDistance = event.clientX - start.x;
        if (
          Math.abs(horizontalDistance) < 48 ||
          Math.abs(horizontalDistance) < Math.abs(event.clientY - start.y)
        )
          return;
        didSwipe.current = true;
        scrollByPage(horizontalDistance > 0 ? -1 : 1);
      }}
      onPointerCancel={() => {
        dragStart.current = undefined;
      }}
      onClickCapture={(event) => {
        if (!didSwipe.current) return;
        event.preventDefault();
        event.stopPropagation();
        didSwipe.current = false;
      }}
    >
      <div className="all-memories-grid memory-grid-page" ref={gridRef} onScroll={handleGridScroll}>
        {items.map(({ memory, asset }) => (
          <MemoryPreview
            key={asset?.id ?? `memory-${memory.id}`}
            memory={memory}
            asset={asset}
            coverMode={!!coverEditor}
            disabled={
              coverEditor && (coverEditor.saving || !asset?.previewUrl || asset.status !== 'READY')
            }
            onOpen={() => {
              if (!coverEditor) onOpen(memory, asset);
              else if (asset) void coverEditor.save({ memory, asset });
            }}
            onDownload={onDownload}
            onDelete={canDelete ? () => onDelete(memory) : undefined}
            selected={selectedMemoryIds.has(memory.id)}
            onToggleSelection={
              onToggleSelection ? () => onToggleSelection(memory.id, asset) : undefined
            }
            draggable={canDelete}
            onDragStart={() => onDragMemory?.(memory)}
          />
        ))}
        {loadingMore &&
          Array.from({ length: 12 }, (_, index) => (
            <span
              className="memory-loading-placeholder"
              key={`loading-${index}`}
              aria-hidden="true"
            />
          ))}
        {loadError && (
          <div className="memory-feed-retry">
            <span>{loadError}</span>
            <button type="button" onClick={onRetry}>
              Повторити
            </button>
          </div>
        )}
      </div>
      {sliderMetrics.thumbSize < 1 && (
        <div
          ref={sliderRef}
          className={sliderVisible ? 'memory-grid-slider is-visible' : 'memory-grid-slider'}
          onPointerDown={(event) => {
            event.stopPropagation();
            sliderDrag.current = event.pointerId;
            event.currentTarget.setPointerCapture(event.pointerId);
            revealSlider();
            scrollToSliderPosition(event.clientY);
          }}
          onPointerMove={(event) => {
            if (sliderDrag.current === event.pointerId) scrollToSliderPosition(event.clientY);
          }}
          onPointerUp={(event) => {
            if (sliderDrag.current === event.pointerId) {
              sliderDrag.current = undefined;
              event.currentTarget.releasePointerCapture(event.pointerId);
            }
          }}
          onPointerCancel={() => {
            sliderDrag.current = undefined;
          }}
          aria-label="Прокрутити спогади"
        >
          <span
            className="memory-grid-scroll-thumb"
            style={{
              top: `${sliderMetrics.progress * (1 - sliderMetrics.thumbSize) * 100}%`,
              height: `${sliderMetrics.thumbSize * 100}%`,
            }}
          />
          {visiblePeriod && (
            <span
              className="memory-grid-scroll-label"
              style={{ top: `${8 + sliderMetrics.progress * 84}%` }}
              aria-live="polite"
            >
              {visiblePeriod}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
