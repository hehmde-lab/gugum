import { useCallback, useState } from 'react';
import { NameForm } from './NameForm';
import { Face, PeopleApi, Person } from './peopleApi';
import { People, useResource, useSave } from './usePeople';
import { ConfirmAction, FaceImage, LoadState, PeopleDialog, Portrait } from './PeopleDialog';

type Props = {
  people: People;
  api: PeopleApi;
  close: () => void;
  done: (message: string) => void;
} & ({ tag: Face; groupId?: never } | { groupId: string; tag?: never });

function otherGroups(people: Person[], category: string, current?: string) {
  return people.filter((p) => p.category === category && p.id !== current);
}

export function ReviewDialog({ people, api, close, done, tag, groupId }: Props) {
  const [selected, select] = useState<Face | undefined>(tag);
  const [dismissing, dismiss] = useState(false);
  const { save, saving, failure, conflict } = useSave(people.handleFailure);
  const { data, ...loading } = useResource(api.summary, people.handleFailure);
  const face = selected;
  const group = data?.people.find((p) => p.id === (groupId ?? tag?.person?.id));
  function refresh() {
    done('Дані змінилися. Перевірте позначки ще раз.');
  }
  function commit(action: () => Promise<void>, message = 'Позначки оновлено.') {
    void save(action, () => done(message));
  }
  return (
    <PeopleDialog
      title={face ? 'Змінити позначку' : group?.placeholder ? 'Хто це?' : 'Перевірити групу'}
      close={conflict ? refresh : close}
      saving={saving}
    >
      {conflict || (data && !face && !group) ? (
        <>
          <p role="alert">Дані змінилися. Перевірте оновлені позначки.</p>
          <button onClick={refresh}>Оновити позначки</button>
        </>
      ) : !data ? (
        <LoadState {...loading} />
      ) : face ? (
        <>
          <div className="face-comparison">
            <FaceImage photo={face} label={face.person?.name ?? 'Хто це?'} />
          </div>
          {dismissing ? (
            <ConfirmAction
              title="Видалити хибну позначку"
              description="Зникне лише ця позначка. Фото та решта позначок залишаться."
              saving={saving}
              cancel={() => dismiss(false)}
              action={() => commit(() => api.decide(face, { action: 'DISMISS' }))}
            />
          ) : (
            <>
              <p>Зміни стосуються лише цієї позначки на фото.</p>
              <NameForm
                targets={otherGroups(data.people, face.category, face.person?.id)}
                saving={saving}
                nameGroup={(name) => commit(() => api.decide(face, { action: 'NAME', name }))}
                transfer={(personId) =>
                  commit(() =>
                    api.decide(face, { action: 'CONFIRM', personId, groupRevision: data.revision }),
                  )
                }
              />
              <div className="people-controls">
                {group && (
                  <button className="secondary" disabled={saving} onClick={() => select(undefined)}>
                    {group.placeholder ? 'Назвати всю групу' : 'Перевірити групу'}
                  </button>
                )}
                <button className="danger-link" disabled={saving} onClick={() => dismiss(true)}>
                  Хибна позначка
                </button>
              </div>
            </>
          )}
        </>
      ) : (
        group && (
          <>
            <h3>
              {group.name} · {group.count} фото в усій колекції
            </h3>
            <GroupPhotos
              api={api}
              people={people}
              groupId={group.id}
              select={select}
              saving={saving}
            />
            <p>Ім’я побачать усі, хто має доступ до колекції.</p>
            <NameForm
              group={group}
              targets={otherGroups(data.people, group.category, group.id)}
              saving={saving}
              nameGroup={(name) =>
                commit(
                  () => api.updateGroup(group.id, data.revision, { name }),
                  'Ім’я групи збережено.',
                )
              }
              transfer={(personId) =>
                commit(
                  () => api.updateGroup(group.id, data.revision, { personId }),
                  'Групи об’єднано.',
                )
              }
            />
          </>
        )
      )}
      {failure && !conflict && (
        <p role="alert" className="form-error">
          {failure}
        </p>
      )}
    </PeopleDialog>
  );
}

function GroupPhotos({
  api,
  people,
  groupId,
  select,
  saving,
}: {
  api: PeopleApi;
  people: People;
  groupId: string;
  select: (face: Face) => void;
  saving: boolean;
}) {
  const [page, setPage] = useState(0);
  const load = useCallback(
    (signal: AbortSignal) => api.reviews(signal, page, groupId),
    [api, groupId, page],
  );
  const { data, ...loading } = useResource(load, people.handleFailure);
  if (!data) return <LoadState {...loading} />;
  return (
    <>
      <div className="group-members" role="group" aria-label="Фото групи">
        {data.items.map((face, index) => (
          <button
            type="button"
            key={face.id}
            className="person-choice"
            disabled={saving}
            aria-label={'Змінити позначку на фото № ' + (index + 1)}
            onClick={() => select(face)}
          >
            <Portrait photo={face} />
          </button>
        ))}
      </div>
      {(page > 0 || data.hasMore) && (
        <div className="people-controls">
          {page > 0 && (
            <button className="secondary" disabled={saving} onClick={() => setPage(page - 1)}>
              Попередні фото
            </button>
          )}
          <span>Сторінка {page + 1}</span>
          {data.hasMore && (
            <button className="secondary" disabled={saving} onClick={() => setPage(page + 1)}>
              Наступні фото
            </button>
          )}
        </div>
      )}
    </>
  );
}
