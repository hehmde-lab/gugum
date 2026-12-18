import { type RefObject, useEffect, useRef, useState } from 'react';
import type { People } from '../people/usePeople';
import { FaceTags } from '../people/FaceTags';
import { Asset, Memory } from '../../../api';
import { ViewerMedia } from './ViewerMedia';
import { MemoryDetails } from './MemoryDetails';
import { MediaTypeIndicator } from '../MediaLabels';
import { DeleteIcon, DownloadIcon, ExpandIcon } from '../icons';
import { browseUrl, previewAsset } from '../previews';
import { formatSize } from '../../../shared/format';

export type ViewerProps = {
  people?: People;
  owner?: boolean;
  memory: Memory;
  memories: Memory[];
  albumName?: string;
  sourceAlbum?: string;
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
    memories,
    selectedAssetId,
    position,
    onClose,
    onSelectMemory,
    onRequestNextMemory,
  } = props;
  const [expanded, setExpanded] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const readyAssets = memory.assets.filter((asset) => asset.status === 'READY');
  const activeAsset =
    readyAssets.find((asset) => asset.id === selectedAssetId) ??
    readyAssets.find((asset) => asset.viewUrl) ??
    readyAssets[0];
  const immersive = expanded && Boolean(activeAsset?.viewUrl);
  const index = memories.findIndex(
    (item) =>
      item.id === memory.id && (!props.people?.active || item.assets[0]?.id === selectedAssetId),
  );
  const previousMemory = index > 0 ? memories[index - 1] : undefined;
  const nextMemory = index >= 0 ? memories[index + 1] : undefined;
  const previous = previousMemory
    ? () => onSelectMemory(previousMemory, previewAsset(previousMemory))
    : undefined;
  const next = nextMemory
    ? () => onSelectMemory(nextMemory, previewAsset(nextMemory))
    : onRequestNextMemory && (() => onRequestNextMemory(memory));

  useViewerDialog(dialog, onClose);
  return (
    <dialog
      ref={dialog}
      className="memory-viewer-backdrop"
      aria-modal="true"
      aria-label={`Спогад ${memory.title}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onCancel={onClose}
      onKeyDown={(event) => {
        if ((event.target as HTMLElement).closest('input, textarea, video')) return;
        if (event.key === 'ArrowLeft') previous?.();
        if (event.key === 'ArrowRight') next?.();
      }}
    >
      {browseUrl(activeAsset) && (
        <img className="memory-viewer-background" src={browseUrl(activeAsset)} alt="" />
      )}
      <div className={immersive ? 'memory-viewer immersive' : 'memory-viewer'}>
        <header className="memory-viewer-head">
          <span className="memory-viewer-source">{props.sourceAlbum ?? 'Усі спогади'}</span>
          {position && (
            <span
              className="memory-viewer-position"
              aria-label={`Спогад ${position.current} з ${position.total}`}
            >
              · {position.current} / {position.total}
            </span>
          )}
          {activeAsset?.viewUrl && (
            <button
              type="button"
              className="memory-viewer-immersive-toggle"
              onClick={() => setExpanded(!immersive)}
              aria-label={immersive ? 'Повернути деталі спогаду' : 'На весь екран'}
              title={immersive ? 'Повернути деталі' : 'На весь екран'}
            >
              <ExpandIcon expanded={immersive} />
            </button>
          )}
          <button
            type="button"
            className="memory-viewer-close"
            onClick={onClose}
            aria-label="Закрити перегляд спогаду"
          >
            ×
          </button>
        </header>
        <div className="memory-viewer-content" key={memory.id}>
          <div className="memory-viewer-print">
            {memory.assets.length > 0 && (
              <ViewerMedia
                {...props}
                activeAsset={activeAsset}
                immersiveView={immersive}
                previousMemory={previousMemory}
                nextMemory={nextMemory}
              />
            )}
            <div className="memory-viewer-details" hidden={immersive}>
              <MemoryDetails
                memory={memory}
                albumName={props.albumName}
                canEdit={props.canEdit}
                onUpdate={props.onUpdate}
              />
              {props.people?.api &&
                props.people.data?.enabled &&
                activeAsset?.contentType.startsWith('image/') && (
                  <FaceTags
                    key={activeAsset.id}
                    api={props.people.api}
                    people={props.people}
                    assetId={activeAsset.id}
                    owner={Boolean(props.owner)}
                    onCloseViewer={onClose}
                  />
                )}
              {readyAssets.length > 1 && (
                <OtherAssets
                  readyAssets={readyAssets}
                  activeAsset={activeAsset}
                  onSelectMemory={onSelectMemory}
                  memory={memory}
                />
              )}
            </div>
          </div>
        </div>
        <ViewerActions
          memory={memory}
          activeAsset={activeAsset}
          immersive={immersive}
          onDownload={props.onDownload}
          onDelete={props.onDelete}
          canDelete={props.canDelete}
          previous={previous}
          next={next}
        />
      </div>
    </dialog>
  );
}

function ViewerActions({
  memory,
  activeAsset,
  immersive,
  onDownload,
  onDelete,
  canDelete,
  previous,
  next,
}: Pick<ViewerProps, 'memory' | 'onDownload' | 'onDelete' | 'canDelete'> & {
  activeAsset?: Asset;
  immersive: boolean;
  previous?: () => void;
  next?: () => void;
}) {
  return (
    <footer className="memory-viewer-actions">
      {previous && (
        <button
          type="button"
          className="memory-viewer-nav"
          onClick={previous}
          aria-label="Попередній спогад"
        >
          ‹
        </button>
      )}
      {!immersive && activeAsset && (
        <button
          type="button"
          className="memory-viewer-action"
          onClick={() => onDownload(memory, activeAsset)}
          aria-label={`Зберегти ${activeAsset.filename}`}
        >
          <DownloadIcon /> Зберегти
          <small className="memory-viewer-file">
            {activeAsset.filename} · {formatSize(activeAsset.sizeBytes)}
          </small>
        </button>
      )}
      {!immersive && canDelete && (
        <button
          type="button"
          className="memory-viewer-action delete"
          onClick={onDelete}
          aria-label="Видалити спогад"
        >
          <DeleteIcon /> Видалити
        </button>
      )}
      {next && (
        <button
          type="button"
          className="memory-viewer-nav next"
          onClick={next}
          aria-label="Наступний спогад"
        >
          ›
        </button>
      )}
    </footer>
  );
}
function OtherAssets({
  readyAssets,
  activeAsset,
  onSelectMemory,
  memory,
}: Pick<ViewerProps, 'memory' | 'onSelectMemory'> & { readyAssets: Asset[]; activeAsset: Asset }) {
  return (
    <div className="memory-viewer-assets" aria-label="Прикріплені медіафайли">
      {readyAssets.map((asset) => (
        <button
          key={asset.id}
          type="button"
          aria-pressed={asset.id === activeAsset?.id}
          onClick={() => onSelectMemory(memory, asset)}
          aria-label={`Відкрити ${asset.filename}`}
        >
          {browseUrl(asset) ? (
            <img src={browseUrl(asset)} alt="" />
          ) : (
            <MediaTypeIndicator asset={asset} />
          )}
        </button>
      ))}
    </div>
  );
}
function useViewerDialog(dialog: RefObject<HTMLDialogElement>, onClose: () => void) {
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (element.showModal) element.showModal();
    else element.open = true;
    return () => element.close?.();
  }, [dialog]);
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);
}
