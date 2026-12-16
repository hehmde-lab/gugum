import { Asset, Memory } from '../../../api';
import { MemoryPreview } from './MemoryPreview';

export function MemoryList({
  memories,
  onOpen,
  canDelete,
  onDownload,
  onDelete,
}: {
  memories: Memory[];
  onOpen: (memory: Memory) => void;
  canDelete: boolean;
  onDownload: (memory: Memory, asset: Asset) => void;
  onDelete: (memory: Memory) => void;
}) {
  return (
    <div className="memory-list">
      {memories.map((memory) => (
        <MemoryPreview
          latest
          key={memory.id}
          memory={memory}
          onOpen={() => onOpen(memory)}
          onDownload={onDownload}
          onDelete={canDelete ? () => onDelete(memory) : undefined}
        />
      ))}
    </div>
  );
}
