import { request } from '../../../api';

export type FacePhoto = {
  assetId: string;
  memoryId: number;
  previewUrl: string;
  x: number;
  y: number;
  w: number;
  h: number;
};
export type Person = {
  id: string;
  category: string;
  name: string;
  count: number;
  portrait: FacePhoto;
  placeholder: boolean;
};

export type Face = FacePhoto & {
  id: string;
  revision: number;
  category: string;
  person: Person | null;
};
export type PeopleSummary = {
  revision: number;
  people: Person[];
  categories: Pick<Person, 'id' | 'name' | 'count'>[];
};
type Page = { items: Face[]; hasMore: boolean; total: number };
type Decision =
  | { action: 'CONFIRM'; personId: string; groupRevision: number }
  | { action: 'NAME'; name: string }
  | { action: 'DISMISS' };

export function peopleApi(token: string, collectionId: number) {
  const url = '/api/collections/' + collectionId;
  function read<T>(path: string, signal: AbortSignal) {
    return request<T>(url + path, { signal }, token);
  }
  function write(path: string, body: unknown) {
    return request<void>(url + path, { method: 'PUT', body: JSON.stringify(body) }, token);
  }
  return {
    summary: (signal: AbortSignal, albumId?: number) =>
      read<PeopleSummary>('/people' + (albumId === undefined ? '' : '?albumId=' + albumId), signal),
    reviews: (signal: AbortSignal, page: number, personId: string) =>
      read<Page>('/face-reviews?' + new URLSearchParams({ page: String(page), personId }), signal),
    tags: (signal: AbortSignal, assetId: string) =>
      read<Face[]>('/face-tags?assetId=' + encodeURIComponent(assetId), signal),
    updateGroup: (id: string, revision: number, change: { name: string } | { personId: string }) =>
      write('/people/' + encodeURIComponent(id), { revision, ...change }),
    decide: (face: Face, decision: Decision) =>
      write('/faces/' + encodeURIComponent(face.id) + '/decision', {
        revision: face.revision,
        ...decision,
      }),
  };
}
export type PeopleApi = ReturnType<typeof peopleApi>;
