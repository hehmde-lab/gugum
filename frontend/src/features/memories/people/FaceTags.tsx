import { useCallback, useState } from 'react';
import { categoryLabel } from './category';
import { Face, PeopleApi } from './peopleApi';
import { ReviewDialog } from './ReviewDialog';
import { People, useResource } from './usePeople';

export function FaceTags({
  assetId,
  people,
  api,
  owner,
  onCloseViewer,
}: {
  assetId: string;
  people: People;
  api: PeopleApi;
  owner: boolean;
  onCloseViewer: () => void;
}) {
  const [tag, setTag] = useState<Face>();
  const load = useCallback((signal: AbortSignal) => api.tags(signal, assetId), [api, assetId]);
  const { data, failure, retry } = useResource(load, people.handleFailure);
  if (failure)
    return (
      <button className="secondary" onClick={retry}>
        Завантажити позначки ще раз
      </button>
    );
  if (!data?.length) return null;
  return (
    <div className="people-controls viewer-tags">
      <span>На фото</span>
      {data.map((face, index) => {
        const label = face.person?.name ?? categoryLabel(face.category) + ' · автоматично';
        return owner && 'revision' in face ? (
          <button
            key={face.id}
            className="secondary"
            aria-label={'Змінити позначку · ' + label + ' · № ' + (index + 1)}
            onClick={() => setTag(face)}
          >
            {label}
          </button>
        ) : face.person ? (
          <strong key={face.id}>{label}</strong>
        ) : (
          <span className="detected" key={face.id}>
            {label}
          </span>
        );
      })}
      {owner && tag && (
        <ReviewDialog
          people={people}
          api={api}
          tag={tag}
          close={() => setTag(undefined)}
          done={() => {
            setTag(undefined);
            people.refresh();
            if (people.active) onCloseViewer();
            else retry();
          }}
        />
      )}
    </div>
  );
}
