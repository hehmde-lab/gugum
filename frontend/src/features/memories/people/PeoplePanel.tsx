import { useRef, useState } from 'react';
import type { PeopleSummary } from './peopleApi';
import { Collection } from '../../../api';
import { People, useSave } from './usePeople';
import { ConfirmAction, PeopleDialog, Portrait } from './PeopleDialog';
import { ScanPicker } from './ScanPicker';
import { ReviewDialog } from './ReviewDialog';
import { PossibleMatches } from './PossibleMatches';
import './people.css';

type Mode = 'scan' | 'review' | 'disable' | 'forget';
type PanelProps = {
  people: People;
  collection: Collection;
  visible: boolean;
  total: number;
};
export function PeoplePanel({ people, collection, visible, total }: PanelProps) {
  const { active, api, data, failed, clear, refresh } = people;
  const [mode, setMode] = useState<Mode>();
  const [folded, setFolded] = useState(false);
  const [notice, notify] = useState('');
  const toggle = useRef<HTMLButtonElement>(null);
  const { save, saving, failure } = useSave(people.handleFailure);
  const owner = collection.canManage;
  if (!visible || !api || (!owner && !active && !data?.enabled)) return null;
  function open(next: Mode) {
    notify('');
    setMode(next);
  }
  function close() {
    setMode(undefined);
  }
  function done(message: string) {
    notify(message);
    close();
    refresh();
    requestAnimationFrame(() => toggle.current?.focus({ preventScroll: true }));
  }
  const props = { api, people, close, done };
  const pending = data?.pending ?? 0;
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
            {owner && pending > 0 && folded && (
              <span className="people-count">До перевірки · {pending}</span>
            )}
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
          <>
            {data.enabled && <Filters people={people} data={data} />}
            {owner && <OwnerActions data={data} open={open} />}
          </>
        )}
      </div>
      {owner && !folded && active && !active.automatic && data?.enabled && (
        <PossibleMatches
          key={JSON.stringify([active.id, people.albumId])}
          api={api}
          people={people}
          personId={active.id}
        />
      )}
      {active && (
        <div className="people-controls active-person">
          {!active.automatic && <span className="people-count">Підтверджені фото</span>}
          <strong>
            {active.name} · {total} фото
          </strong>
          <button
            className="secondary"
            onClick={() => {
              clear();
              toggle.current?.focus();
            }}
          >
            Зняти фільтр
          </button>
          {owner && !folded && data && !active.automatic && (
            <button className="danger-link" onClick={() => open('forget')}>
              Забути ім’я
            </button>
          )}
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {owner && data && mode === 'scan' && (
        <ScanPicker {...props} collectionName={collection.name} />
      )}
      {owner && data && mode === 'review' && <ReviewDialog {...props} />}
      {owner &&
        data &&
        (mode === 'disable' || (mode === 'forget' && active && !active.automatic)) && (
          <PeopleDialog
            title={mode === 'forget' ? 'Забути ім’я?' : 'Вимкнути розпізнавання?'}
            close={close}
            saving={saving}
          >
            <ConfirmAction
              saving={saving}
              cancel={close}
              title={mode === 'forget' ? 'Забути ім’я' : 'Вимкнути й видалити дані розпізнавання'}
              description={
                mode === 'forget'
                  ? 'Це стосується всієї колекції. Буде оброблено всі фото з підтвердженим іменем «' +
                    active?.name +
                    '» і всі непідтверджені збіги для цього імені, зокрема непевні. З цих фото буде видалено всі позначки, навіть позначки інших людей і тварин. Ці фото буде виключено з перевірки. Самі фото залишаться.'
                  : 'Імена, позначки людей і тварин, підказки та дані про зовнішність і обличчя в усій колекції буде видалено. Фото залишаться.'
              }
              action={() =>
                void save(
                  () => (mode === 'forget' && active ? api.forget(active.id) : api.disable()),
                  () => {
                    clear();
                    done('Дані розпізнавання видалено.');
                  },
                )
              }
            />
            {failure && (
              <p role="alert" className="form-error">
                {failure}
              </p>
            )}
          </PeopleDialog>
        )}
    </section>
  );
}
function OwnerActions({ data, open }: { data: PeopleSummary; open: (mode: Mode) => void }) {
  const pending = data.pending;
  return (
    <>
      <div className="people-controls people-actions">
        {pending > 0 && (
          <button onClick={() => open('review')}>Перевірити підказки · {pending}</button>
        )}
        <button className="secondary" onClick={() => open('scan')}>
          {data.enabled ? 'Фото для перевірки' : 'Вибрати фото'}
        </button>
      </div>
      {data.enabled ? (
        <div className="people-controls people-count">
          <span>Щодня о 03:00 UTC ·</span>
          <span>
            У черзі · {data.queued} &nbsp; Перевірено · {data.completed}
          </span>
          {data.failed > 0 && <span role="status">Не вдалося перевірити · {data.failed}</span>}
          <button className="danger-link" onClick={() => open('disable')}>
            Вимкнути розпізнавання
          </button>
        </div>
      ) : (
        <p>
          На вибраних фото Gugum шукатиме людей і тварин за зовнішністю та порівнюватиме обличчя.
          Автоматичні категорії й підтверджені імена бачитимуть усі, хто має доступ до колекції.
        </p>
      )}
    </>
  );
}
function Filters({ people, data }: { people: People; data: PeopleSummary }) {
  if (!data.people.length && !data.categories.length) return <p>Тут ще немає позначок.</p>;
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
        <>
          <p className="people-count">Підтверджені імена</p>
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
                <span className="people-count">{person.count} фото</span>
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
