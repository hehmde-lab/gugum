import { useCallback, useState } from 'react';
import { NameForm } from './NameForm';
import { MatchChoices, MatchLevel } from './MatchChoices';
import { categoryLabel } from './category';
import { Face, PeopleApi, Person } from './peopleApi';
import { People, useResource, useSave } from './usePeople';
import { ConfirmAction, FaceImage, LoadState, PeopleDialog } from './PeopleDialog';

type Props = { people: People; api: PeopleApi; close: () => void; done: (message: string) => void };
export function ReviewDialog({
  people,
  api,
  close,
  done,
  tag,
  galleryPersonId,
}: { tag?: Face; galleryPersonId?: string } & Props) {
  const [page, setPage] = useState(0);
  const [version, reload] = useState(0);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [count, setCount] = useState(0);
  const { save, saving, failure, conflict } = useSave(people.handleFailure);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const [batch, summary] = await Promise.all([
        tag ? { items: [tag], hasMore: false } : api.reviews(signal, page),
        api.summary(signal),
      ]);
      return { ...batch, people: summary.people };
    },
    [api, page, tag],
  );
  const { data, ...loading } = useResource(load, people.handleFailure, version);
  const face = data?.items.find((candidate) => !skipped.has(candidate.id));
  const message = skipped.size
    ? 'До пропущених позначок можна повернутися пізніше.'
    : 'Усі підказки перевірено.';
  function commit(action: () => Promise<void>, removed = true) {
    void save(action, () => {
      if (tag) {
        done('Позначки оновлено.');
        return;
      }
      if (removed) setCount((n) => n + 1);
      setPage(0);
      reload((v) => v + 1);
      people.refresh();
    });
  }
  return (
    <PeopleDialog
      title={galleryPersonId ? 'Перевірити збіг' : tag ? 'Змінити позначку' : 'Перевірити підказки'}
      close={conflict ? () => done('Дані змінилися. Перевірте позначки ще раз.') : close}
      saving={saving}
    >
      {!tag && <p role="status">Уся колекція · Опрацьовано {count}</p>}
      {conflict ? (
        <>
          <p role="alert">Дані змінилися. Перевірте оновлені позначки перед підтвердженням.</p>
          <button onClick={() => done('Дані змінилися. Перевірте позначки ще раз.')}>
            Оновити позначки
          </button>
        </>
      ) : !data ? (
        <LoadState {...loading} />
      ) : face ? (
        <Decision
          key={face.id + ':' + face.revision}
          people={data.people.filter((p) => p.category === face.category)}
          face={face}
          galleryPersonId={galleryPersonId}
          api={api}
          commit={commit}
          saving={saving}
          skip={tag ? close : () => setSkipped((ids) => new Set([...ids, face.id]))}
        />
      ) : data.hasMore ? (
        <button onClick={() => setPage((n) => n + 1)}>Наступні позначки</button>
      ) : (
        <>
          <p role="status">{message}</p>
          <button onClick={() => done(message)}>Готово</button>
        </>
      )}
      {failure && !conflict && (
        <p role="alert" className="form-error">
          {failure}
        </p>
      )}
    </PeopleDialog>
  );
}

function Decision({
  galleryPersonId,
  people,
  face,
  api,
  commit,
  saving,
  skip,
}: {
  galleryPersonId?: string;
  people: Person[];
  face: Face;
  api: PeopleApi;
  commit: (action: () => Promise<void>, removed?: boolean) => void;
  saving: boolean;
  skip: () => void;
}) {
  const [personId, choose] = useState('');
  const [confirm, setConfirm] = useState<Removal>();

  const [manual, setManual] = useState(false);
  const matches = face.candidates;
  const galleryMatch = matches.find((match) => match.person.id === galleryPersonId);
  const reviewing = !face.person && !manual && matches.length > 0;
  const selected = reviewing
    ? matches.length === 1 && face.level === 'STRONG' && matches[0].level === 'STRONG'
      ? matches[0]
      : matches.find((item) => item.person.id === personId)
    : undefined;
  const person = people.find((x) => x.id === personId);
  const reference = selected?.person ?? person;
  const otherNames = people.filter((p) => !matches.some((item) => item.person.id === p.id));
  return (
    <>
      {!face.person && (
        <div role="status">
          <MatchLevel level={galleryMatch?.level ?? face.level} />
          {galleryMatch && (
            <span>
              {' '}
              Галерея «{galleryMatch.person.name}» · варіант № {galleryMatch.rank}
            </span>
          )}
        </div>
      )}
      <h3 aria-live="polite">
        {selected
          ? 'Це ' + selected.person.name + '?'
          : face.person
            ? 'На фото · ' + face.person.name
            : 'Хто це?'}
      </h3>
      <div className="face-comparison">
        {reference && <FaceImage photo={reference.portrait} label="Підтверджене фото" />}
        <FaceImage
          photo={face}
          label={
            face.hasFace
              ? 'Людина · знайдено обличчя'
              : categoryLabel(face.category) + ' · автоматично'
          }
        />
      </div>
      {confirm ? (
        <ConfirmAction
          {...removals[confirm]}
          saving={saving}
          cancel={() => setConfirm(undefined)}
          action={() =>
            commit(() =>
              confirm === 'exclude'
                ? api.exclude(face.assetId)
                : api.decide(face, { action: confirm === 'dismiss' ? 'DISMISS' : 'UNLINK' }),
            )
          }
        />
      ) : (
        <>
          {reviewing && (
            <p className="muted">
              Схожий одяг або забарвлення можуть ввести в оману. Перевірте підказку.
            </p>
          )}
          <p>Підтверджене ім’я побачать усі, хто має доступ до колекції.</p>
          {reviewing ? (
            <MatchChoices
              matches={matches}
              selected={selected}
              galleryPersonId={galleryPersonId}
              saving={saving}
              choose={choose}
              nameManually={() => {
                choose('');
                setManual(true);
              }}
              decide={(action, id) =>
                commit(() => api.decide(face, { action, personId: id }), action === 'CONFIRM')
              }
            />
          ) : (
            <NameForm
              people={otherNames}
              currentId={face.person?.id}
              personId={personId}
              choose={choose}
              saving={saving}
              back={
                manual
                  ? () => {
                      choose('');
                      setManual(false);
                    }
                  : undefined
              }
              save={(choice) => commit(() => api.decide(face, choice))}
            />
          )}
          <div className="people-controls">
            {face.person ? (
              <button
                className="danger-link"
                onClick={() => setConfirm('unlink')}
                disabled={saving}
              >
                Зняти позначку
              </button>
            ) : (
              <button className="secondary" onClick={skip} disabled={saving}>
                Пропустити
              </button>
            )}
            <button className="danger-link" disabled={saving} onClick={() => setConfirm('dismiss')}>
              Хибна позначка
            </button>
            <button className="danger-link" onClick={() => setConfirm('exclude')} disabled={saving}>
              Не аналізувати це фото
            </button>
          </div>
        </>
      )}
    </>
  );
}
type Removal = 'dismiss' | 'exclude' | 'unlink';
const removals: Record<Removal, { title: string; description: string }> = {
  dismiss: {
    title: 'Видалити хибну позначку',
    description:
      'Цю позначку та пов’язане з нею ім’я буде видалено з цього фото. Решта позначок і саме фото залишаться.',
  },
  exclude: {
    title: 'Не аналізувати це фото',
    description:
      'Усі позначки людей і тварин та дані про зовнішність і обличчя на цьому фото буде видалено. Фото залишиться.',
  },
  unlink: {
    title: 'Зняти позначку',
    description: 'Ім’я зникне лише з цієї позначки. Фото залишиться.',
  },
};
