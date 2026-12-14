import { useEffect, useRef, useState } from 'react';
import { Asset } from '../../../api';
import { useMemorySwipe } from './useMemorySwipe';
import { useImageZoom } from './useImageZoom';
import { previewAsset, browseUrl } from '../previews';
import type { ViewerProps } from './MemoryViewer';
export function ViewerMedia({
  memory,
  memories,
  activeAsset,
  selectedAssetId,
  onSelectMemory,
  onRequestNextMemory,
  onOriginalLoaded,
  onRefreshAsset,
  immersiveView,
}: ViewerProps & { activeAsset?: Asset; immersiveView: boolean }) {
  const {
    imageZoom,
    imagePan,
    zoomOrigin,
    activeMedia,
    fullImage,
    touchPoints,
    onPointerDown,
    onPointerMove,
    onPointerEnd,
  } = useImageZoom(activeAsset, immersiveView, selectedAssetId);

  const [originalImageLoaded, setOriginalImageLoaded] = useState(false);
  const originalImageLoadNotified = useRef(false);
  useEffect(() => {
    originalImageLoadNotified.current = false;
    setOriginalImageLoaded(false);
  }, [memory.id, selectedAssetId, activeAsset?.viewUrl]);
  const selectedMemoryIndex = memories.findIndex((candidate) => candidate.id === memory.id);
  const previousMemory = selectedMemoryIndex > 0 ? memories[selectedMemoryIndex - 1] : undefined;
  const nextMemory =
    selectedMemoryIndex >= 0 && selectedMemoryIndex < memories.length - 1
      ? memories[selectedMemoryIndex + 1]
      : undefined;
  const { activeMediaClassName, activeMediaStyle, swipeHandlers } = useMemorySwipe(
    touchPoints,
    imageZoom,
    previousMemory,
    nextMemory,
    memory,
    onSelectMemory,
    onRequestNextMemory,
  );
  const markOriginalImageLoaded = () => {
    if (originalImageLoadNotified.current) return;
    originalImageLoadNotified.current = true;
    setOriginalImageLoaded(true);
    onOriginalLoaded(memory);
  };
  return (
    <div className="memory-viewer-media" {...swipeHandlers}>
      {previousMemory && (
        <div className="memory-viewer-adjacent previous" aria-hidden="true">
          {browseUrl(previewAsset(previousMemory)) ? (
            <img src={browseUrl(previewAsset(previousMemory))} alt="" />
          ) : (
            <span />
          )}
        </div>
      )}
      {activeAsset?.contentType.startsWith('image/') && activeAsset.viewUrl ? (
        <div
          ref={activeMedia}
          className={activeMediaClassName}
          style={activeMediaStyle}
          aria-label="Масштабування зображення коліщатком миші або жестом двома пальцями"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        >
          {!originalImageLoaded && activeAsset.previewUrl && (
            <img
              className="memory-viewer-original-preload"
              src={activeAsset.viewUrl}
              alt=""
              aria-hidden="true"
              onLoad={markOriginalImageLoaded}
              onError={() => onRefreshAsset(memory, activeAsset)}
            />
          )}
          <img
            ref={fullImage}
            className="memory-viewer-full-image is-loaded"
            draggable={false}
            src={
              !originalImageLoaded && activeAsset.previewUrl
                ? activeAsset.previewUrl
                : activeAsset.viewUrl
            }
            alt={activeAsset.filename}
            decoding="async"
            onLoad={() => {
              if (!activeAsset.previewUrl || originalImageLoaded) markOriginalImageLoaded();
            }}
            onError={() => onRefreshAsset(memory, activeAsset)}
            style={{
              cursor: imageZoom > 1 ? 'grab' : 'zoom-in',
              transform: `translate(${imagePan.x}px, ${imagePan.y}px) scale(${imageZoom})`,
              transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`,
            }}
          />
        </div>
      ) : activeAsset?.viewUrl ? (
        <div className={activeMediaClassName} style={activeMediaStyle}>
          <video
            className="memory-viewer-full-video"
            controls
            autoPlay
            playsInline
            preload="metadata"
            src={activeAsset.viewUrl}
            onError={() => onRefreshAsset(memory, activeAsset)}
          />
        </div>
      ) : (
        <div className="memory-viewer-empty">У цьому спогаді ще немає готового медіа.</div>
      )}
      {nextMemory && (
        <div className="memory-viewer-adjacent next" aria-hidden="true">
          {browseUrl(previewAsset(nextMemory)) ? (
            <img src={browseUrl(previewAsset(nextMemory))} alt="" />
          ) : (
            <span />
          )}
        </div>
      )}
      {previousMemory && (
        <button
          type="button"
          className="memory-viewer-nav previous"
          onClick={() => onSelectMemory(previousMemory, previewAsset(previousMemory))}
          aria-label="Попередній спогад"
        >
          ‹
        </button>
      )}
      {nextMemory && (
        <button
          type="button"
          className="memory-viewer-nav next"
          onClick={() => onSelectMemory(nextMemory, previewAsset(nextMemory))}
          aria-label="Наступний спогад"
        >
          ›
        </button>
      )}
    </div>
  );
}
