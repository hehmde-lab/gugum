import { useRef, useState } from 'react';
import type { PeopleSummary } from './peopleApi';
import { People } from './usePeople';
import { Portrait } from './PeopleDialog';
import { ReviewDialog } from './ReviewDialog';
import './people.css';

type PanelProps = {
  people: People;
  visible: boolean;
  total: number;
};
export function PeoplePanel({ people, visible, total }: PanelProps) {
  const { active, api, data, failed, clear, refresh } = people;
  const [reviewing, setReviewing] = useState(false);
  const [folded, setFolded] = useState(false);
  const [notice, notify] = useState('');
  const toggle = useRef<HTMLButtonElement>(null);
  if (!visible || !api || people.denied) return null;
  const selected = data?.people.find((p) => p.id === active?.id);
  const pending = data?.people.filter((p) => p.placeholder).length ?? 0;
  function done(message: string) {
    notify(message);
    setReviewing(false);
    refresh();
    requestAnimationFrame(() => toggle.current?.focus({ preventScroll: true }));
  }
  return (
    <section className="people-panel" aria-label="Люди й тварини на фото">
      <div className="people-head">
        <h2>
          <button
            type="button"
            className="people-toggle"
            ref={toggle}
            aria-expanded={!folded}
            aria-controls="people-body"
            onClick={() => setFolded(!folded)}
          >
            Люди й тварини{' '}
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m5 9 7 7 7-7" />
            </svg>
            {pending > 0 && folded && <span className="people-count">Без імені · {pending}</span>}
          </button>
        </h2>
      </div>
      <div id="people-body" hidden={folded}>
        {failed ? (
          <p role="status">
            Не вдалося оновити позначки.{' '}
            <button className="secondary" onClick={refresh}>
              Повторити
            </button>
          </p>
        ) : !data ? (
          <p role="status">Завантажуємо…</p>
        ) : (
          <Filters people={people} data={data} />
        )}
      </div>
      {active && (
        <div className="people-controls active-person">
          <strong>
            {active.name} · {total} фото
          </strong>
          {selected && (
            <button
              onClick={() => {
                notify('');
                setReviewing(true);
              }}
            >
              {selected.placeholder ? 'Назвати групу' : 'Перевірити групу'}
            </button>
          )}
          <button
            className="secondary"
            onClick={() => {
              clear();
              toggle.current?.focus();
            }}
          >
            Зняти фільтр
          </button>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {reviewing && selected && (
        <ReviewDialog
          api={api}
          people={people}
          groupId={selected.id}
          close={() => setReviewing(false)}
          done={done}
        />
      )}
    </section>
  );
}
function Filters({ people, data }: { people: People; data: PeopleSummary }) {
  if (!data.people.length && !data.categories.length)
    return <p>Тут ще немає позначок. Gugum щодня перевіряє нові фото.</p>;
  return (
    <>
      {data.categories.length > 0 && (
        <div className="category-filters" role="group" aria-label="Автоматичні категорії">
          <span className="people-count">Визначено автоматично</span>
          {data.categories.map((item) => (
            <button
              key={item.id}
              aria-pressed={people.active?.id === item.id}
              onClick={() => (people.active?.id === item.id ? people.clear() : people.select(item))}
            >
              {item.name} · {item.count}
            </button>
          ))}
        </div>
      )}
      {data.people.length > 0 && (
        <div className="people-portraits" role="group" aria-label="Фільтр за іменем">
          {data.people.map((person) => (
            <button
              className="person-choice"
              key={person.id}
              onClick={() =>
                people.active?.id === person.id ? people.clear() : people.select(person)
              }
              aria-pressed={people.active?.id === person.id}
            >
              <Portrait photo={person.portrait} />
              <span>{person.name}</span>
              {person.placeholder && <span className="who">Хто це?</span>}
              <span className="people-count">{person.count} фото</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}
