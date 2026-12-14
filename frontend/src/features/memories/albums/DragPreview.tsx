import type { MemoryTouchDrag } from './useAlbumDrop';
import { previewAsset, browseUrl } from '../previews';
export function DragPreview({ dragPreview }: { dragPreview: MemoryTouchDrag }) {
  return (
    <div
      className="memory-drag-preview"
      style={{ left: dragPreview.x, top: dragPreview.y }}
      aria-hidden="true"
    >
      <span className="memory-drag-airplane">
        <span className="memory-drag-preview-image">
          {browseUrl(previewAsset(dragPreview.memory)) ? (
            <img src={browseUrl(previewAsset(dragPreview.memory))} alt="" />
          ) : (
            <span>✦</span>
          )}
        </span>
        <svg className="memory-drag-airplane-shape" viewBox="0 0 240 160" aria-hidden="true">
          <path className="airplane-base" d="M10 78 230 8 137 151 105 103Z" />
          <path className="airplane-top-wing" d="M10 78 230 8 130 89Z" />
          <path className="airplane-bottom-wing" d="m10 78 120 11-25 14Z" />
          <path className="airplane-fold-line" d="M10 78 130 89 230 8M130 89l7 62" />
        </svg>
      </span>
    </div>
  );
}
