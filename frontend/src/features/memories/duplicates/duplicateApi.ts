import { request, Session, uploadHeaders } from '../../../api';

export type Match = {
  id: string;
  memoryId: number;
  assetId: string;
  title: string;
  createdAt: string;
  capturedAt: string | null;
  fileModifiedAt?: string | null;
  captureTimeUnzoned: boolean;
  albumIds: number[];
  assetCount: number;
  previewUrl: string | null;
};
export type CheckContext = { session: Session; collectionId: number; signal: AbortSignal };
type Fingerprint = { id: string; sizeBytes: number; sha256: string };
type Page = { matches: Match[]; hasMore: boolean };

function post<T>({ session, collectionId, signal }: CheckContext, action: string, body: object) {
  signal.throwIfAborted();
  return request<T>(
    `/api/collections/${collectionId}/memories/duplicate-${action}`,
    {
      method: 'POST',
      headers: uploadHeaders(session),
      signal,
      body: JSON.stringify(body),
    },
    session.accessToken,
  );
}

export const duplicateApi = {
  candidates: (context: CheckContext, sizes: number[]) =>
    post<{ sizes: number[]; incomplete: boolean }>(context, 'candidates', { sizes }),
  matches: (context: CheckContext, files: Fingerprint[], page: number) =>
    post<Page>(context, 'matches', { files, page }),
  recheck: (context: CheckContext, assetIds: string[], page: number) =>
    post<Page>(context, 'recheck', { assetIds, page }),
  link: (context: CheckContext, { memoryId, assetId, assetCount }: Match, albumId: number) =>
    post<void>(context, 'link', { memoryId, assetId, assetCount, albumId }),
};
