import { Face, Match } from './peopleApi';
import { Portrait } from './PeopleDialog';

const labels = {
  STRONG: 'Сильний збіг',
  UNCERTAIN: 'Непевний збіг',
  UNKNOWN: 'Збігів не знайдено',
};

export function MatchLevel({ level }: { level: Face['level'] }) {
  return (
    <span className="match-level" data-level={level}>
      {labels[level]}
    </span>
  );
}

type Props = {
  matches: Match[];
  galleryPersonId?: string;
  selected?: Match;
  choose: (id: string) => void;
  decide: (action: 'CONFIRM' | 'REJECT', personId: string) => void;
  nameManually: () => void;
  saving: boolean;
};

export function MatchChoices({
  matches,
  galleryPersonId,
  selected,
  choose,
  decide,
  nameManually,
  saving,
}: Props) {
  const singleStrong = matches.length === 1 && selected?.level === 'STRONG';
  return (
    <>
      {!singleStrong && (
        <>
          <p>Оберіть, з ким порівняти фото. Ви можете відхилити кожен збіг окремо.</p>
          <div className="people-portraits match-choices" role="group" aria-label="Варіанти збігу">
            {matches.map(({ person, rank, level }) => (
              <button
                className="person-choice"
                aria-pressed={selected?.person.id === person.id}
                disabled={saving}
                key={person.id}
                onClick={() => choose(selected?.person.id === person.id ? '' : person.id)}
              >
                <Portrait photo={person.portrait} />
                <span>
                  № {rank} · {person.name}
                </span>
                <MatchLevel level={level} />
                {galleryPersonId === person.id && (
                  <span className="people-count">Відкрита галерея</span>
                )}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="dialog-actions">
        <button
          disabled={saving || !selected}
          className="secondary"
          onClick={() => selected && decide('REJECT', selected.person.id)}
        >
          Відхилити збіг
        </button>
        <button
          disabled={saving || !selected}
          onClick={() => selected && decide('CONFIRM', selected.person.id)}
        >
          Підтвердити
        </button>
      </div>
      <button className="secondary" disabled={saving} onClick={nameManually}>
        Указати інше ім’я
      </button>
    </>
  );
}
