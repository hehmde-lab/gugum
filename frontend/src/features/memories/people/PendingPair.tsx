import { useCallback, useState } from 'react';
import { ApiError } from '../../../api';
import type { PendingFace, PeopleApi } from './peopleApi';
import { FaceImage, LoadState, Portrait } from './PeopleDialog';
import { useResource } from './usePeople';

type Props = {
  face: PendingFace;
  revision: number;
  api: PeopleApi;
  onError: (reason: unknown) => void;
  saving: boolean;
  failure?: string;
  cancel: () => void;
  pair: (other: PendingFace) => void;
};

export function PendingPair({
  face,
  revision,
  api,
  onError,
  saving,
  failure,
  cancel,
  pair,
}: Props) {
  const [page, move] = useState(0);
  const [selection, select] = useState<string>();
  const [attempted, setAttempted] = useState<string>();
  const load = useCallback(
    async (signal: AbortSignal) => {
      const result = await api.pairOptions(signal, face.id, page);
      if (result.revision !== revision) throw new ApiError(409, 'Позначки змінилися.');
      return result;
    },
    [api, face.id, page, revision],
  );
  const { data, ...loading } = useResource(load, onError);
  const other = data?.items.find((item) => item.id === selection) ?? data?.items[0];
  return (
    <>
      <div className="pair-navigation">
        <button autoFocus className="secondary" disabled={saving} onClick={cancel}>
          Назад
        </button>
        {data && (page > 0 || data.hasMore) && (
          <div className="animal-pager">
            <button
              className="secondary"
              aria-label="Попередня сторінка"
              disabled={saving || !page}
              onClick={() => move(page - 1)}
            >
              ‹
            </button>
            <span className="people-count" aria-live="polite">
              Сторінка {page + 1}
            </span>
            <button
              className="secondary"
              aria-label="Наступна сторінка"
              disabled={saving || !data.hasMore}
              onClick={() => move(page + 1)}
            >
              ›
            </button>
          </div>
        )}
      </div>
      <div className="animal-pair pending-pair">
        <FaceImage photo={face} label="Перше фото" />
        {other ? (
          <FaceImage key={'photo-' + other.id} photo={other} label="Друге фото" />
        ) : !data ? (
          <LoadState {...loading} />
        ) : (
          <p role="status">Інших фото тварин цього виду без групи немає.</p>
        )}
        {other && (
          <>
            <Portrait photo={face} />
            <Portrait key={other.id} photo={other} />
          </>
        )}
      </div>
      {data && data.items.length > 1 && (
        <div className="group-members pair-options" role="group" aria-label="Вибрати друге фото">
          {data.items.map((item, i) => (
            <button
              key={item.id}
              className="person-choice"
              aria-pressed={item.id === other?.id}
              aria-label={'Позначка ' + (i + 1)}
              disabled={saving}
              onClick={() => select(item.id)}
            >
              <Portrait photo={item} />
            </button>
          ))}
        </div>
      )}
      {other && <p>Та сама тварина? Групу побачать усі в колекції.</p>}
      {failure && other && attempted === other.id && (
        <p role="alert" className="form-error">
          {failure}
        </p>
      )}
      {other && (
        <button
          disabled={saving}
          onClick={() => {
            setAttempted(other.id);
            pair(other);
          }}
        >
          Створити групу без імені
        </button>
      )}
    </>
  );
}
