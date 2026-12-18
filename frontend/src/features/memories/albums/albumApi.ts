import { request } from '../../../api';

export function editAlbum(
  token: string,
  collectionId: number,
  albumId: number,
  change: { name: string } | { coverAssetId: string } | 'delete',
  signal: AbortSignal,
) {
  const init =
    change === 'delete' ? { method: 'DELETE' } : { method: 'PATCH', body: JSON.stringify(change) };
  return request<void>(
    `/api/collections/${collectionId}/albums/${albumId}`,
    { ...init, signal },
    token,
  );
}
