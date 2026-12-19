import { useCallback, useRef, useState } from 'react';
import { ApiError } from '../../../api';
import type { AnimalSuggestion, Face, PeopleApi, PeopleSummary, Person } from './peopleApi';
import { ConfirmAction, LoadState, PeopleDialog, Portrait } from './PeopleDialog';
import { People, useResource, useSave } from './usePeople';

type Pair = { suggestion: AnimalSuggestion; first: Person; second: Person };
type Props = {
  data: PeopleSummary;
  api: PeopleApi;
  people: People;
  done: (message: string) => void;
};

export function AnimalSuggestions(props: Props) {
  const [open, setOpen] = useState(false);
  const people = new Map(props.data.people.map((person) => [person.id, person]));
  const pairs = (props.data.suggestions ?? []).flatMap((suggestion) => {
    const first = people.get(suggestion.personId);
    const second = people.get(suggestion.targetId);
    return first && second ? [{ suggestion, first, second }] : [];
  });
  if (!pairs.length) return null;
  return (
    <>
      <button className="review-pairs" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Схожі тварини · {pairs.length}
      </button>
      {open && <CompareAnimals {...props} pairs={pairs} close={() => setOpen(false)} />}
    </>
  );
}

// A decision applies across albums. Compare the full groups, even from a filtered view.
async function groupPhotos(api: PeopleApi, signal: AbortSignal, id: string) {
  const photos: Face[] = [];
  for (let page = 0; ; page++) {
    const { items, hasMore } = await api.reviews(signal, page, id);
    if (!items.length) throw new ApiError(404, 'Група більше не містить фото.');
    photos.push(...items);
    if (!hasMore) return photos;
  }
}

function CompareAnimals({
  api,
  data,
  people,
  done,
  pairs,
  close,
}: Props & { pairs: Pair[]; close: () => void }) {
  const [index, setIndex] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const accept = useRef<HTMLButtonElement>(null);
  const { suggestion, first, second } = pairs[index];
  const [missing, setMissing] = useState(false);
  const { handleFailure } = people;
  const onError = useCallback(
    (reason: unknown) => {
      if (reason instanceof ApiError && reason.status === 404) setMissing(true);
      else handleFailure(reason);
    },
    [handleFailure],
  );
  const { save, saving, conflict, failure } = useSave(onError);
  const load = useCallback(
    (signal: AbortSignal) =>
      Promise.all([groupPhotos(api, signal, first.id), groupPhotos(api, signal, second.id)]),
    [api, first.id, second.id],
  );
  const { data: photos, ...loading } = useResource(load, onError);
  function finish(message: string) {
    close();
    done(message);
  }
  function refresh() {
    finish('Дані змінилися. Перевірте пари ще раз.');
  }
  function decide(accept: boolean) {
    void save(
      () => api.decideSuggestion(suggestion, data.revision, accept),
      () => {
        if (accept && people.active?.id === first.id) people.select(second);
        finish(accept ? 'Групи об’єднано.' : 'Групи залишилися окремими.');
      },
    );
  }
  return (
    <PeopleDialog
      title="Це та сама тварина?"
      close={conflict || missing ? refresh : close}
      saving={saving}
    >
      {conflict || missing ? (
        <>
          <p role="alert">Дані змінилися. Перевірте оновлені групи.</p>
          <button autoFocus onClick={refresh}>
            Оновити позначки
          </button>
        </>
      ) : (
        <>
          {pairs.length > 1 && !confirm && (
            <Pager index={index} count={pairs.length} select={setIndex} disabled={saving} />
          )}
          {!photos ? (
            <LoadState {...loading} />
          ) : (
            <>
              <div className="animal-pair" key={index}>
                <AnimalPhotos person={first} photos={photos[0]} disabled={saving} />
                <AnimalPhotos person={second} photos={photos[1]} disabled={saving} />
              </div>
              {confirm ? (
                <ConfirmAction
                  title="Об’єднати групи"
                  description={`У всій колекції фото з групи «${first.name}» перейдуть до групи «${second.name}». Окремої групи «${first.name}» більше не буде.`}
                  saving={saving}
                  cancel={() => {
                    setConfirm(false);
                    requestAnimationFrame(() => accept.current?.focus());
                  }}
                  action={() => decide(true)}
                />
              ) : (
                <div className="dialog-actions">
                  <button className="secondary" disabled={saving} onClick={() => decide(false)}>
                    Різні тварини
                  </button>
                  <button ref={accept} disabled={saving} onClick={() => setConfirm(true)}>
                    Та сама тварина
                  </button>
                </div>
              )}
            </>
          )}
          {failure && (
            <p role="alert" className="form-error">
              {failure}
            </p>
          )}
        </>
      )}
    </PeopleDialog>
  );
}

function AnimalPhotos({
  person,
  photos,
  disabled,
}: {
  person: Person;
  photos: Face[];
  disabled: boolean;
}) {
  const [index, select] = useState(0);
  return (
    <div role="group" aria-label={person.name}>
      <Portrait key={photos[index].id} photo={photos[index]} />
      <strong>{person.name}</strong>
      {photos.length > 1 ? (
        <Pager
          index={index}
          count={photos.length}
          select={select}
          disabled={disabled}
          name={person.name}
        />
      ) : (
        <span className="people-count">1 фото</span>
      )}
    </div>
  );
}

type PagerProps = {
  index: number;
  count: number;
  select: (index: number) => void;
  name?: string;
  disabled: boolean;
};
function Pager({ index, count, select, name, disabled }: PagerProps) {
  const previous = name ? `Попереднє фото · ${name}` : 'Попередня пара';
  const next = name ? `Наступне фото · ${name}` : 'Наступна пара';
  return (
    <div className="animal-pager">
      <button
        className="secondary"
        disabled={disabled || index === 0}
        aria-label={previous}
        onClick={() => select(index - 1)}
      >
        ‹
      </button>
      <span className="people-count" aria-live="polite">
        {name ? `${index + 1}/${count}` : `Пара ${index + 1} з ${count}`}
      </span>
      <button
        className="secondary"
        disabled={disabled || index === count - 1}
        aria-label={next}
        onClick={() => select(index + 1)}
      >
        ›
      </button>
    </div>
  );
}
