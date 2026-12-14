import { AlbumSummaryPage, Asset, Memory, MemoryPreviewChunk } from '../../api';

export function previewAsset(memory: Memory) {
  return (
    memory.assets.find(
      (asset) =>
        asset.status === 'READY' && asset.previewUrl && asset.contentType.startsWith('image/'),
    ) ?? memory.assets.find((asset) => asset.status === 'READY' && asset.previewUrl)
  );
}

export function browseUrl(asset?: Asset) {
  return asset?.previewUrl ?? undefined;
}
export function previewUrlIsStillValid(expiresAt: string | null) {
  return Boolean(expiresAt && new Date(expiresAt).getTime() > Date.now() + 30_000);
}

export function retainPreviewUrl(previous: Memory | undefined, next: Memory): Memory {
  if (!previous) return next;
  const previousAssets = new Map(previous.assets.map((asset) => [asset.id, asset]));
  return {
    ...next,
    assets: next.assets.map((asset) => {
      const oldAsset = previousAssets.get(asset.id);
      return oldAsset?.previewUrl && previewUrlIsStillValid(oldAsset.previewUrlExpiresAt)
        ? {
            ...asset,
            previewUrl: oldAsset.previewUrl,
            previewUrlExpiresAt: oldAsset.previewUrlExpiresAt,
          }
        : asset;
    }),
  };
}

export function retainChunkPreviewUrls(
  previous: MemoryPreviewChunk | undefined,
  next: MemoryPreviewChunk,
): MemoryPreviewChunk {
  if (!previous) return next;
  const previousMemories = new Map(previous.items.map((item) => [item.memory.id, item.memory]));
  return {
    ...next,
    items: next.items.map((item) => ({
      ...item,
      memory: retainPreviewUrl(previousMemories.get(item.memory.id), item.memory),
    })),
  };
}

export function retainLatestPreviewUrls(previous: Memory[] | undefined, next: Memory[]) {
  if (!previous) return next;
  const previousMemories = new Map(previous.map((memory) => [memory.id, memory]));
  return next.map((memory) => retainPreviewUrl(previousMemories.get(memory.id), memory));
}

export function retainAlbumPreviewUrls(
  previous: AlbumSummaryPage | undefined,
  next: AlbumSummaryPage,
): AlbumSummaryPage {
  if (!previous) return next;
  const previousAssets = new Map(
    previous.items.flatMap((album) => album.previews).map((asset) => [asset.assetId, asset]),
  );
  return {
    ...next,
    items: next.items.map((album) => ({
      ...album,
      previews: album.previews.map((asset) => {
        const oldAsset = previousAssets.get(asset.assetId);
        return oldAsset?.viewUrl && previewUrlIsStillValid(oldAsset.expiresAt)
          ? { ...asset, viewUrl: oldAsset.viewUrl, expiresAt: oldAsset.expiresAt }
          : asset;
      }),
    })),
  };
}

export function previewPlaceholder(asset?: Asset) {
  if (!asset) return 'Без медіа';
  if (asset.status === 'PENDING_UPLOAD') return 'Завантаження медіа…';
  if (asset.previewStatus === 'PENDING') return 'У черзі створення перегляду…';
  if (asset.previewStatus === 'PROCESSING') return 'Створюємо перегляд…';
  return 'Перегляд недоступний';
}
