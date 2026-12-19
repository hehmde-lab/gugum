import { request, Session, uploadHeaders } from '../../../api';

const batchSize = 100;

export async function trashMemories(
  session: Session,
  collectionId: number,
  ids: number[],
  signal: AbortSignal,
  onProgress: (moved: number) => void,
) {
  for (let start = 0; start < ids.length; start += batchSize) {
    const memoryIds = ids.slice(start, start + batchSize);
    await request<void>(
      `/api/collections/${collectionId}/memories/trash`,
      {
        method: 'POST',
        headers: uploadHeaders(session),
        body: JSON.stringify({ memoryIds }),
        signal,
      },
      session.accessToken,
    );
    signal.throwIfAborted();
    onProgress(start + memoryIds.length);
  }
}
