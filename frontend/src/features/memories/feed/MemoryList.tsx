import { Memory } from '../../../api';
import { MediaTypeIndicator, VideoPlayOverlay } from '../MediaLabels';
import { previewAsset, browseUrl, previewPlaceholder } from '../previews';
import { formatDate } from '../../../shared/format';

function MemoryUpdate({ memory, onOpen }: { memory: Memory; onOpen: () => void }) {
  const displayedAsset = previewAsset(memory);
  const readyForPreview = displayedAsset?.status === 'READY' && browseUrl(displayedAsset);
  return (
    <button
      type="button"
      className="memory-preview-card memory-update"
      onClick={onOpen}
      aria-label={`Відкрити спогад ${memory.title}`}
    >
      <span className="memory-preview-image">
        {readyForPreview && displayedAsset ? (
          <img src={browseUrl(displayedAsset)} alt="" loading="lazy" decoding="async" />
        ) : (
          <span>{previewPlaceholder(displayedAsset)}</span>
        )}
        <MediaTypeIndicator asset={displayedAsset} />
        <VideoPlayOverlay asset={displayedAsset} />
      </span>
      <span className="memory-preview-body">
        <span className="memory-preview-title">{memory.title}</span>
        <span className="memory-update-meta">
          {formatDate(memory.createdAt)} · {memory.createdByEmail}
        </span>
        {memory.description && (
          <span className="memory-update-description">{memory.description}</span>
        )}
      </span>
    </button>
  );
}
export function MemoryList({
  memories,
  onOpen,
}: {
  memories: Memory[];
  onOpen: (memory: Memory) => void;
}) {
  return (
    <div className="memory-list">
      {memories.map((memory) => (
        <MemoryUpdate key={memory.id} memory={memory} onOpen={() => onOpen(memory)} />
      ))}
    </div>
  );
}
