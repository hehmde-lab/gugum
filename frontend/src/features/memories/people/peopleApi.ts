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
export type AnimalSuggestion = { personId: string; targetId: string; score: number };
export type PeopleSummary = {
  revision: number;
  reviewCount: number;
  people: Person[];
  categories: Pick<Person, 'id' | 'name' | 'count'>[];
  suggestions?: AnimalSuggestion[];
};
type Page<T = Face> = { items: T[]; hasMore: boolean; total: number; revision: number };
export type PendingFace = Face & { candidates: Person[] };
export type Decision =
  | { action: 'CONFIRM'; personId: string; groupRevision: number }
  | { action: 'NAME'; name: string; groupRevision?: number }
  | { action: 'DISMISS'; groupRevision?: number };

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
    pending: (signal: AbortSignal, page: number) =>
      read<Page<PendingFace>>('/face-reviews?pending=true&page=' + page, signal),
    pairOptions: (signal: AbortSignal, faceId: string, page: number) =>
      read<Page<PendingFace>>(
        '/faces/' + encodeURIComponent(faceId) + '/pair?page=' + page,
        signal,
      ),
    tags: (signal: AbortSignal, assetId: string) =>
      read<Face[]>('/face-tags?assetId=' + encodeURIComponent(assetId), signal),
    updateGroup: (id: string, revision: number, change: { name: string } | { personId: string }) =>
      write('/people/' + encodeURIComponent(id), { revision, ...change }),
    decideSuggestion: (
      { personId, targetId }: AnimalSuggestion,
      revision: number,
      accept: boolean,
    ) =>
      write('/people/' + encodeURIComponent(personId) + '/suggestion', {
        revision,
        targetId,
        accept,
      }),
    pair: (face: PendingFace, other: PendingFace, groupRevision: number) =>
      write('/faces/' + encodeURIComponent(face.id) + '/pair', {
        revision: face.revision,
        groupRevision,
        otherFaceId: other.id,
        otherRevision: other.revision,
      }),
    decide: (face: Face, decision: Decision) =>
      write('/faces/' + encodeURIComponent(face.id) + '/decision', {
        revision: face.revision,
        ...decision,
      }),
  };
}
export type PeopleApi = ReturnType<typeof peopleApi>;
