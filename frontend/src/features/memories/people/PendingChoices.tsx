import { useCallback, useState } from 'react';
import { ApiError } from '../../../api';
import type { Decision, PendingFace, PeopleApi, Person } from './peopleApi';
import { ConfirmAction, LoadState, Portrait } from './PeopleDialog';
import { useResource } from './usePeople';

type Props = {
  api: PeopleApi;
  face: PendingFace;
  revision: number;
  onError: (reason: unknown) => void;
  decide: (decision: Decision & { groupRevision: number }) => void;
  compare?: () => void;
  saving: boolean;
};
type Choices = {
  groups: Person[];
  select: (person: Person) => void;
  label: string;
};

function GroupChoices({ groups, select, label }: Choices) {
  return (
    <div className="people-portraits" role="group" aria-label={label}>
      {groups.map((group, index) => (
        <button key={group.id} className="person-choice" onClick={() => select(group)}>
          <Portrait photo={group.portrait} />
          <span>{group.name}</span>
          <span className="people-count">
            № {index + 1} · {group.count} фото
          </span>
        </button>
      ))}
    </div>
  );
}

function GroupPicker({
  api,
  face,
  revision,
  onError,
  select,
}: Pick<Props, 'api' | 'face' | 'revision' | 'onError'> & Pick<Choices, 'select'>) {
  const [search, setSearch] = useState('');
  const load = useCallback(
    async (signal: AbortSignal) => {
      const [summary, tags] = await Promise.all([
        api.summary(signal),
        api.tags(signal, face.assetId),
      ]);
      if (summary.revision !== revision) throw new ApiError(404, 'Групи змінилися.');
      const present = new Set(tags.map((tag) => tag.person?.id));
      return summary.people.filter(
        (group) => group.category === face.category && !present.has(group.id),
      );
    },
    [api, face.assetId, face.category, revision],
  );
  const { data, ...loading } = useResource(load, onError);
  if (!data) return <LoadState {...loading} />;
  if (!data.length) return <p role="status">У колекції ще немає відповідних груп.</p>;
  const groups = data.filter((group) =>
    group.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <>
      <label>
        Знайти групу в колекції
        <input
          type="search"
          autoFocus
          autoComplete="off"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      {groups.length ? (
        <GroupChoices groups={groups} select={select} label="Вибрати групу" />
      ) : (
        <p role="status">Груп не знайдено.</p>
      )}
    </>
  );
}

export function PendingChoices({ api, face, revision, onError, decide, compare, saving }: Props) {
  const [mode, setMode] = useState<'suggestions' | 'picker' | 'create' | 'dismiss'>('suggestions');
  const [target, select] = useState<Person>();
  const [name, setName] = useState('');
  function cancel() {
    setMode('suggestions');
  }
  if (target)
    return (
      <>
        <div className="pending-target">
          <Portrait photo={target.portrait} />
          <strong>
            {target.name} · {target.count} фото
          </strong>
        </div>
        <div className="dialog-actions" key="confirm-assignment">
          <button
            className="secondary"
            disabled={saving}
            autoFocus
            onClick={() => select(undefined)}
          >
            Скасувати
          </button>
          <button
            disabled={saving}
            onClick={() =>
              decide({ action: 'CONFIRM', personId: target.id, groupRevision: revision })
            }
          >
            Додати до групи
          </button>
        </div>
      </>
    );
  if (mode === 'dismiss')
    return (
      <ConfirmAction
        title="Видалити хибну позначку"
        description="Зникне лише ця позначка. Фото та решта позначок залишаться."
        saving={saving}
        cancel={cancel}
        action={() => decide({ action: 'DISMISS', groupRevision: revision })}
      />
    );
  if (mode === 'create')
    return (
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (!saving && name.trim())
            decide({ action: 'NAME', name: name.trim(), groupRevision: revision });
        }}
      >
        <label>
          Ім’я для нової групи
          <input
            required
            maxLength={100}
            autoFocus
            autoComplete="off"
            value={name}
            disabled={saving}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <p>Ім’я побачать усі, хто має доступ до колекції.</p>
        <div className="dialog-actions">
          <button type="button" className="secondary" disabled={saving} onClick={cancel}>
            Скасувати
          </button>
          <button disabled={saving || !name.trim()}>Створити групу</button>
        </div>
      </form>
    );
  if (mode === 'picker')
    return (
      <>
        <GroupPicker api={api} face={face} revision={revision} onError={onError} select={select} />
        <button className="secondary" onClick={cancel}>
          Назад
        </button>
      </>
    );
  return (
    <>
      {face.candidates.length ? (
        <div className="pending-matches">
          <h3>Найближчі збіги</h3>
          <GroupChoices groups={face.candidates} select={select} label="Найближчі збіги" />
        </div>
      ) : (
        <p>Схожих груп не знайдено.</p>
      )}
      {compare && (
        <button className="secondary" onClick={compare}>
          Порівняти з іншим фото
        </button>
      )}
      <div className="people-controls">
        <button className="secondary" onClick={() => setMode('picker')}>
          Вибрати групу
        </button>
        <button className="secondary" onClick={() => setMode('create')}>
          Нова група
        </button>
        <button className="danger-link" onClick={() => setMode('dismiss')}>
          Хибна позначка
        </button>
      </div>
    </>
  );
}
