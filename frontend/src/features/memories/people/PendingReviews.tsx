import { useCallback, useState } from 'react';
import { ApiError } from '../../../api';
import type { Decision, PeopleApi } from './peopleApi';
import type { People } from './usePeople';
import { useResource, useSave } from './usePeople';
import { FaceImage, LoadState, PeopleDialog, Portrait } from './PeopleDialog';
import { PendingChoices } from './PendingChoices';
import { PendingPair } from './PendingPair';

type Props = {
  api: PeopleApi;
  people: People;
  done: (message: string) => void;
};

export function PendingReviews({ count, ...props }: Props & { count: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="review-pairs" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Без групи · {count}
      </button>
      {open && <Queue {...props} close={() => setOpen(false)} />}
    </>
  );
}

function Queue({ api, people, done, close }: Props & { close: () => void }) {
  const [{ page, index }, move] = useState({ page: 0, index: 0 });
  const [changes, refresh] = useState(0);
  const [outdated, setOutdated] = useState(false);
  const [attempted, setAttempted] = useState<string>();
  const [comparing, setComparing] = useState(false);
  const { handleFailure } = people;
  const onError = useCallback(
    (reason: unknown) => {
      if (reason instanceof ApiError && [404, 409].includes(reason.status)) setOutdated(true);
      else handleFailure(reason);
    },
    [handleFailure],
  );
  const { save, saving, failure } = useSave(onError);
  const load = useCallback((signal: AbortSignal) => api.pending(signal, page), [api, page]);
  const { data, ...loading } = useResource(load, onError, changes);
  const items = data?.items ?? [];
  const last = items.length - 1;
  const current = index < 0 ? last : Math.min(index, last);
  const face = items[current];
  const start = data?.hasMore ? page * items.length : (data?.total ?? 0) - items.length;
  const stale = outdated || (data && !face && data.total > 0);
  function finish(message: string) {
    close();
    done(message);
  }
  function exit() {
    if (stale) finish('Дані змінилися. Перевірте позначки ще раз.');
    else if (changes) finish('Позначки оновлено.');
    else close();
  }
  function decide(decision: Decision) {
    setAttempted(face.id);
    void save(
      () => api.decide(face, decision),
      () => {
        // On removal the next detection takes this slot. Re-fetch to get its current revision.
        if (data?.total === 1) return finish('Усі позначки перевірено.');
        if (page > 0 && !data?.hasMore && items.length === 1) move({ page: page - 1, index: -1 });
        else move({ page, index: current });
        refresh((n) => n + 1);
      },
    );
  }
  return (
    <PeopleDialog title="Позначки без групи" close={exit} saving={saving}>
      {stale ? (
        <>
          <p role="alert">Дані змінилися. Перевірте оновлені позначки.</p>
          <button autoFocus onClick={exit}>
            Оновити позначки
          </button>
        </>
      ) : !data ? (
        <LoadState {...loading} />
      ) : !face ? (
        <>
          <p role="status">Усі позначки перевірено.</p>
          <button onClick={() => finish('Усі позначки перевірено.')}>Готово</button>
        </>
      ) : comparing ? (
        <PendingPair
          face={face}
          revision={data.revision}
          api={api}
          onError={onError}
          saving={saving}
          failure={failure}
          cancel={() => setComparing(false)}
          pair={(other) => {
            setAttempted(undefined);
            void save(
              () => api.pair(face, other, data.revision),
              () => finish('Створено групу без імені з двох фото.'),
            );
          }}
        />
      ) : (
        <>
          <div className="animal-pager">
            <button
              className="secondary"
              disabled={saving || (!page && !current)}
              aria-label="Попередня позначка"
              onClick={() =>
                move(current ? { page, index: current - 1 } : { page: page - 1, index: -1 })
              }
            >
              ‹
            </button>
            <span className="people-count" aria-live="polite">
              Уся колекція · {start + current + 1} із {data.total}
            </span>
            <button
              className="secondary"
              disabled={saving || (current === last && !data.hasMore)}
              aria-label="Наступна позначка"
              onClick={() =>
                move(current === last ? { page: page + 1, index: 0 } : { page, index: current + 1 })
              }
            >
              ›
            </button>
          </div>
          <div className="pending-photo">
            <FaceImage
              key={face.id}
              photo={face}
              label={face.category === 'person' ? 'Хто в рамці?' : 'Яка тварина в рамці?'}
            />
            <Portrait key={'crop-' + face.id} photo={face} />
          </div>
          <PendingChoices
            key={face.id}
            face={face}
            revision={data.revision}
            api={api}
            decide={decide}
            compare={
              face.category !== 'person' && data.total > 1 ? () => setComparing(true) : undefined
            }
            saving={saving}
            onError={onError}
          />
          {failure && attempted === face.id && (
            <p role="alert" className="form-error">
              {failure}
            </p>
          )}
        </>
      )}
    </PeopleDialog>
  );
}
