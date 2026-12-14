import { useEffect, useState } from 'react';
import { Asset, Memory } from '../../../api';
import { ViewerMedia } from './ViewerMedia';
import { MemoryDetails } from './MemoryDetails';
import { MediaTypeIndicator } from '../MediaLabels';
import { EraserIcon, DuplicateIcon, ExpandIcon } from '../icons';
import { browseUrl } from '../previews';
import { formatSize } from '../../../shared/format';

export type ViewerProps = {
  memory: Memory;
  memories: Memory[];
  albumName?: string;
  position?: { current: number; total: number };
  selectedAssetId?: string;
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
  onSelectMemory: (memory: Memory, asset?: Asset) => void;
  onRequestNextMemory?: (memory: Memory) => void;
  onOriginalLoaded: (memory: Memory) => void;
  onRefreshAsset: (memory: Memory, asset: Asset) => void;
  onUpdate: (title: string, description: string) => Promise<void>;
  onDownload: (memory: Memory, asset: Asset) => void;
  onDelete: () => void;
};
export function MemoryViewer(props: ViewerProps) {
  const {
    memory,
    selectedAssetId,
    position,
    onClose,
    albumName,
    canEdit,
    canDelete,
    onUpdate,
    onSelectMemory,
    onDownload,
    onDelete,
  } = props;
  const [immersiveView, setImmersiveView] = useState(false);
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);
  const readyAssets = memory.assets.filter((asset) => asset.status === 'READY');
  const activeAsset =
    readyAssets.find((asset) => asset.id === selectedAssetId) ??
    readyAssets.find((asset) => asset.viewUrl) ??
    readyAssets[0];
  return (
    <div
      className="memory-viewer-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className={immersiveView ? 'memory-viewer immersive' : 'memory-viewer'}
        role="dialog"
        aria-modal="true"
        aria-label={`Спогад ${memory.title}`}
      >
        {browseUrl(activeAsset) && (
          <div className="memory-viewer-background" aria-hidden="true">
            <img src={browseUrl(activeAsset)} alt="" />
          </div>
        )}
        {position && (
          <div
            className="memory-viewer-position"
            aria-label={`Спогад ${position.current} з ${position.total} в альбомі`}
          >
            <strong>{position.current}</strong>
            <i>/</i>
            <b>{position.total}</b>
          </div>
        )}
        <button
          type="button"
          className="memory-viewer-immersive-toggle"
          onClick={() => setImmersiveView((current) => !current)}
          aria-label={
            immersiveView ? 'Повернути деталі спогаду' : 'Переглянути зображення без деталей'
          }
          title={immersiveView ? 'Повернути деталі' : 'На весь екран'}
        >
          <ExpandIcon expanded={immersiveView} />
        </button>
        <button
          type="button"
          className="memory-viewer-close"
          onClick={onClose}
          aria-label="Закрити перегляд спогаду"
        >
          ×
        </button>
        <div className="memory-viewer-content">
          <ViewerMedia {...props} activeAsset={activeAsset} immersiveView={immersiveView} />
          <div className="memory-viewer-details">
            <MemoryDetails
              memory={memory}
              albumName={albumName}
              canEdit={canEdit}
              onUpdate={onUpdate}
            />
            {activeAsset && (
              <div className="memory-viewer-file">
                <span>
                  {activeAsset.filename} · {formatSize(activeAsset.sizeBytes)}
                </span>
              </div>
            )}
            {readyAssets.length > 1 && (
              <div className="memory-viewer-assets" aria-label="Прикріплені медіафайли">
                {readyAssets.map((asset) => (
                  <button
                    type="button"
                    key={asset.id}
                    className={asset.id === activeAsset?.id ? 'active' : ''}
                    onClick={() => onSelectMemory(memory, asset)}
                    aria-label={`Відкрити ${asset.filename}`}
                  >
                    {browseUrl(asset) ? (
                      <img src={browseUrl(asset)} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <MediaTypeIndicator asset={asset} />
                    )}
                  </button>
                ))}
              </div>
            )}
            {(activeAsset?.status === 'READY' || canDelete) && (
              <div className="memory-viewer-actions" aria-label="Дії зі спогадом">
                {activeAsset?.status === 'READY' && (
                  <button
                    type="button"
                    className="memory-viewer-action"
                    onClick={() => onDownload(memory, activeAsset)}
                    aria-label={`Зберегти ${activeAsset.filename}`}
                    title="Зберегти файл"
                  >
                    <DuplicateIcon />
                    <span>Зберегти</span>
                  </button>
                )}
                {canDelete && (
                  <button
                    type="button"
                    className="memory-viewer-action delete"
                    onClick={onDelete}
                    aria-label="Видалити спогад"
                    title="Видалити спогад"
                  >
                    <EraserIcon />
                    <span>Стерти</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
