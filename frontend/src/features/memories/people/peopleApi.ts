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
};
type ViewerTag = {
  id: string;
  category: string;
  person: Pick<Person, 'id' | 'name'> | null;
};
export type Match = {
  person: Person;
  rank: number;
  level: 'STRONG' | 'UNCERTAIN';
};
export type Face = FacePhoto & {
  id: string;
  revision: number;
  category: string;
  hasFace: boolean;
  person: Person | null;
  level: Match['level'] | 'UNKNOWN';
  candidates: Match[];
};
export type Candidate = Pick<FacePhoto, 'assetId' | 'memoryId' | 'previewUrl'> & {
  revision: number;
  resultRevision: number;
  status: 'AVAILABLE' | 'QUEUED' | 'DONE' | 'EXCLUDED' | 'FAILED';
};
export type PeopleSummary = {
  enabled: boolean;
  generation: number;
  revision: number;
  people: Person[];
  categories: Omit<Person, 'portrait'>[];
  pending: number;
  queued: number;
  failed: number;
  completed: number;
};
type Page<T> = { items: T[]; hasMore: boolean };
type Decision =
  | { action: 'CONFIRM' | 'REJECT'; personId: string }
  | { action: 'NAME'; name: string }
  | { action: 'UNLINK' | 'DISMISS' };

export function peopleApi(token: string, collectionId: number) {
  const url = '/api/collections/' + collectionId;
  function read<T>(path: string, signal: AbortSignal) {
    return request<T>(url + path, { signal }, token);
  }
  function write(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown) {
    return request<void>(url + path, { method, body: JSON.stringify(body) }, token);
  }
  return {
    summary: (signal: AbortSignal, albumId?: number) =>
      read<PeopleSummary>('/people' + (albumId === undefined ? '' : '?albumId=' + albumId), signal),
    candidates: (signal: AbortSignal, page: number) =>
      read<Page<Candidate> & { generation: number }>('/face-scan-candidates?page=' + page, signal),
    reviews: (signal: AbortSignal, page: number, personId?: string, albumId?: number) => {
      const params = new URLSearchParams({ page: String(page) });
      if (personId) params.set('personId', personId);
      if (albumId !== undefined) params.set('albumId', String(albumId));
      return read<Page<Face> & { total: number }>('/face-reviews?' + params, signal);
    },
    tags: (signal: AbortSignal, assetId: string) =>
      read<(ViewerTag | Face)[]>('/face-tags?assetId=' + encodeURIComponent(assetId), signal),
    queue: (generation: number, enable: boolean, selection: Candidate[]) =>
      write('/face-scans', 'POST', {
        generation,
        enable,
        detectPeopleAndAnimals: true,
        assets: selection.map(({ assetId, revision, status, resultRevision }) => ({
          assetId,
          revision,
          resultRevision,
          includeExcluded: status === 'EXCLUDED',
          rescan: status === 'DONE',
        })),
      }),
    decide: (face: Face, decision: Decision) =>
      write('/faces/' + encodeURIComponent(face.id) + '/decision', 'PUT', {
        revision: face.revision,
        ...decision,
      }),
    exclude: (assetId: string) =>
      write('/face-scans/assets/' + encodeURIComponent(assetId), 'DELETE'),
    forget: (personId: string) => write('/people/' + encodeURIComponent(personId), 'DELETE'),
    disable: () => write('/face-recognition', 'DELETE'),
  };
}
export type PeopleApi = ReturnType<typeof peopleApi>;
