import { useAccountName } from '../../../shared/accountNames';
import { captureDateTime, formatCardDate } from '../../../shared/format';
import { useEffect, useRef, useState } from 'react';
import { Asset, Memory } from '../../../api';
import { MemoryTouchDrag } from '../albums/useAlbumDrop';
import { MediaTypeIndicator, VideoPlayOverlay } from '../MediaLabels';
import { DownloadIcon, DeleteIcon } from '../icons';
import { previewAsset, browseUrl, previewPlaceholder } from '../previews';
import { capture } from '../capture';

// Preload a transparent pixel so the browser never needs to snapshot the card behind the plane.
const transparentDragImage = new Image(1, 1);
transparentDragImage.src =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export function MemoryPreview({
  memory,
  latest = false,
  coverMode,
  disabled,
  asset,
  onOpen,
  onDownload,
  onDelete,
  selected,
  onToggleSelection,
  draggable,
  onDragStart,
}: {
  memory: Memory;
  latest?: boolean;
  coverMode?: boolean;
  disabled?: boolean;
  asset?: Asset;
  onOpen: () => void;
  onDownload: (memory: Memory, asset: Asset) => void;
  onDelete?: () => void;
  selected?: boolean;
  onToggleSelection?: () => void;
  draggable?: boolean;
  onDragStart?: () => void;
}) {
  const displayedAsset = asset ?? previewAsset(memory);
  const accountName = useAccountName();
  const creator = accountName(memory.createdByEmail);
  const { capturedAt, unzoned } = capture(memory);
  const memoryDate = capturedAt ?? memory.createdAt;
  const source = capturedAt ? 'Створено' : 'Додано';
  const formatted = formatCardDate(memoryDate, unzoned);
  const date = (
    <time dateTime={captureDateTime(memoryDate, unzoned)} title={source + ' ' + formatted}>
      {latest && source + ' '}
      {formatted}
    </time>
  );
  const readyForPreview = displayedAsset?.status === 'READY' && browseUrl(displayedAsset);
  const readyToDownload = displayedAsset?.status === 'READY';
  const useNativeDrag = draggable && !window.matchMedia('(hover: none), (pointer: coarse)').matches;
  const cardRef = useRef<HTMLElement>(null);
  const touchDrag = useRef<{
    pointerId: number;
    x: number;
    y: number;
    timer?: number;
    active: boolean;
  }>();
  const [isSending, setIsSending] = useState(false);
  const clearTouchDrag = () => {
    if (touchDrag.current?.timer) window.clearTimeout(touchDrag.current.timer);
    touchDrag.current = undefined;
    setIsSending(false);
  };
  useEffect(() => {
    const card = cardRef.current;
    const blockNativeScrollDuringDrag = (event: TouchEvent) => {
      if (touchDrag.current?.active) event.preventDefault();
    };
    card?.addEventListener('touchmove', blockNativeScrollDuringDrag, { passive: false });
    return () => card?.removeEventListener('touchmove', blockNativeScrollDuringDrag);
  }, []);
  const beginTouchDrag = (event: React.PointerEvent<HTMLElement>) => {
    if (
      !draggable ||
      event.pointerType !== 'touch' ||
      (event.target as Element).closest('.memory-selection-toggle, .memory-preview-actions')
    )
      return;
    const card = event.currentTarget;
    const drag: NonNullable<typeof touchDrag.current> = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      active: false,
    };
    drag.timer = window.setTimeout(() => {
      drag.active = true;
      drag.timer = undefined;
      setIsSending(true);
      if (!card.hasPointerCapture(event.pointerId)) card.setPointerCapture(event.pointerId);
      const detail: MemoryTouchDrag = { memory, x: drag.x, y: drag.y };
      window.dispatchEvent(new CustomEvent<Memory>('gugum-memory-drag', { detail: memory }));
      window.dispatchEvent(
        new CustomEvent<MemoryTouchDrag>('gugum-memory-touch-drag-start', { detail }),
      );
    }, 380);
    touchDrag.current = drag;
  };
  const moveTouchDrag = (event: React.PointerEvent<HTMLElement>) => {
    const drag = touchDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.active) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 10) clearTouchDrag();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    window.dispatchEvent(
      new CustomEvent<MemoryTouchDrag>('gugum-memory-touch-drag-move', {
        detail: { memory, x: event.clientX, y: event.clientY },
      }),
    );
  };
  const endTouchDrag = (event: React.PointerEvent<HTMLElement>, cancelled = false) => {
    const drag = touchDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.active) {
      event.preventDefault();
      event.stopPropagation();
      window.dispatchEvent(
        new CustomEvent<MemoryTouchDrag>('gugum-memory-touch-drag-end', {
          detail: { memory, x: event.clientX, y: event.clientY },
        }),
      );
    }
    clearTouchDrag();
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    if (cancelled) window.dispatchEvent(new Event('gugum-memory-drag-end'));
  };
  return (
    <article
      ref={cardRef}
      className={`memory-preview-card${draggable ? ' draggable-memory' : ''}${isSending ? ' memory-is-sending' : ''}${latest ? ' memory-update' : ''}`}
      data-memory-created-at={memoryDate}
      data-memory-unzoned={unzoned || undefined}
      draggable={useNativeDrag}
      onContextMenu={(event) => {
        if (draggable) event.preventDefault();
      }}
      onPointerDown={beginTouchDrag}
      onPointerMove={moveTouchDrag}
      onPointerUp={endTouchDrag}
      onPointerCancel={(event) => endTouchDrag(event, true)}
      onDragStart={(event) => {
        if (!useNativeDrag) {
          event.preventDefault();
          return;
        }
        setIsSending(true);
        event.dataTransfer.setDragImage(transparentDragImage, 0, 0);
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(memory.id));
        window.dispatchEvent(new CustomEvent<Memory>('gugum-memory-drag', { detail: memory }));
        window.dispatchEvent(
          new CustomEvent<MemoryTouchDrag>('gugum-memory-drag-preview', {
            detail: { memory, x: event.clientX, y: event.clientY },
          }),
        );
        onDragStart?.();
      }}
      onDragEnd={() => {
        setIsSending(false);
        window.dispatchEvent(new Event('gugum-memory-drag-end'));
      }}
    >
      {latest && (
        <header className="memory-byline">
          <span aria-hidden="true">{creator.charAt(0).toLocaleUpperCase('uk')}</span>
          <strong title={creator}>{creator}</strong>
          {date}
        </header>
      )}
      {onToggleSelection && (
        <button
          type="button"
          className={selected ? 'memory-selection-toggle selected' : 'memory-selection-toggle'}
          onClick={(event) => {
            event.stopPropagation();
            onToggleSelection();
          }}
          aria-label={
            selected
              ? `Прибрати спогад ${memory.title} з вибраних`
              : `Додати спогад ${memory.title} до вибраних`
          }
          aria-pressed={selected}
          title={selected ? 'Прибрати з вибраних' : 'Вибрати спогад'}
        >
          <span aria-hidden="true">✓</span>
        </button>
      )}
      <button
        type="button"
        className="memory-preview-open"
        disabled={disabled}
        onClick={onOpen}
        aria-label={
          coverMode ? 'Вибрати обкладинку · ' + memory.title : `Відкрити спогад ${memory.title}`
        }
      >
        {(!latest || memory.assets.length > 0) && (
          <span className="memory-preview-image">
            {readyForPreview && displayedAsset ? (
              <img
                src={browseUrl(displayedAsset)}
                alt=""
                draggable={false}
                loading="lazy"
                decoding="async"
              />
            ) : (
              <span>
                {!memory.assets.length && memory.description
                  ? memory.description
                  : previewPlaceholder(displayedAsset ?? memory.assets[0])}
              </span>
            )}
            {displayedAsset && !displayedAsset.contentType.startsWith('image/') && (
              <MediaTypeIndicator asset={displayedAsset} />
            )}
            <VideoPlayOverlay asset={displayedAsset} />
          </span>
        )}
        <span className="memory-preview-body">
          <span className="memory-preview-title">{memory.title}</span>
          {latest
            ? memory.description && (
                <span className="memory-update-description">{memory.description}</span>
              )
            : date}
        </span>
      </button>
      {!coverMode && (readyToDownload || onDelete) && (
        <div className="memory-preview-actions">
          {readyToDownload && displayedAsset && (
            <button
              type="button"
              className="memory-preview-action"
              onClick={() => onDownload(memory, displayedAsset)}
              aria-label={`Завантажити ${displayedAsset.filename}`}
              title="Завантажити"
            >
              <DownloadIcon />
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              className="memory-preview-action delete"
              onClick={onDelete}
              aria-label={`Видалити спогад ${memory.title}`}
              title="Видалити"
            >
              <DeleteIcon />
            </button>
          )}
        </div>
      )}
    </article>
  );
}
