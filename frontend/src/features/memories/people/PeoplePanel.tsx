import { RefObject, useState } from 'react';
import type { PeopleSummary } from './peopleApi';
import { People } from './usePeople';
import { Portrait } from './PeopleDialog';
import { ReviewDialog } from './ReviewDialog';
import { AnimalSuggestions } from './AnimalSuggestions';
import { PendingReviews } from './PendingReviews';
import './people.css';

type PanelProps = {
  people: People;
  visible: boolean;
  total: number;
  toggle: RefObject<HTMLButtonElement>;
};
export function PeoplePanel({ people, visible, total, toggle }: PanelProps) {
  const { active, api, data, failed, clear, refresh } = people;
  const [reviewing, setReviewing] = useState(false);
  const [notice, notify] = useState('');
  if ((!visible && !active) || !api || people.denied) return null;
  const selected = data?.people.find((p) => p.id === active?.id);
  function done(message: string) {
    notify(message);
    setReviewing(false);
    refresh();
    requestAnimationFrame(() => toggle.current?.focus({ preventScroll: true }));
  }
  return (
    <section className="people-panel" aria-label="Знайомі">
      {visible && (
        <div id="people-body">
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
            <Filters people={people} data={data} done={done} />
          )}
        </div>
      )}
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
function Filters({
  people,
  data,
  done,
}: {
  people: People;
  data: PeopleSummary;
  done: (message: string) => void;
}) {
  if (!data.people.length && !data.categories.length && !data.reviewCount)
    return <p>Тут ще немає позначок. Gugum щодня перевіряє нові фото.</p>;
  return (
    <>
      <div className="people-tools">
        {data.categories.length > 0 && (
          <div className="category-filters" role="group" aria-label="Автоматичні категорії">
            <span className="people-count">Визначено автоматично</span>
            {data.categories.map((item) => (
              <button
                key={item.id}
                aria-pressed={people.active?.id === item.id}
                onClick={() =>
                  people.active?.id === item.id ? people.clear() : people.select(item)
                }
              >
                {item.name} · {item.count}
              </button>
            ))}
          </div>
        )}
        {people.api && data.reviewCount > 0 && (
          <PendingReviews people={people} api={people.api} count={data.reviewCount} done={done} />
        )}
        {people.api && !!data.suggestions?.length && (
          <AnimalSuggestions
            key={data.revision}
            data={data}
            api={people.api}
            people={people}
            done={done}
          />
        )}
      </div>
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
