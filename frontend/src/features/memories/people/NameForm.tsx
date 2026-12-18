import { useState } from 'react';
import { Person } from './peopleApi';
import { ConfirmAction, Portrait } from './PeopleDialog';

type Props = {
  group?: Person;
  targets: Person[];
  saving: boolean;
  nameGroup: (name: string) => void;
  transfer: (targetId: string) => void;
};
export function NameForm({ group, targets, saving, nameGroup, transfer }: Props) {
  const [name, setName] = useState(group && !group.placeholder ? group.name : '');
  const [choosing, choose] = useState(false);
  const [target, select] = useState<Person>();
  if (target)
    return (
      <>
        <Portrait photo={target.portrait} />
        <ConfirmAction
          title={group ? 'Об’єднати групи' : 'Перенести позначку'}
          description={
            group
              ? 'Усі фото з групи «' +
                group.name +
                '» перейдуть до групи «' +
                target.name +
                '». Окремої групи «' +
                group.name +
                '» більше не буде.'
              : 'Перенести лише цю позначку до групи «' + target.name + '»?'
          }
          saving={saving}
          cancel={() => select(undefined)}
          action={() => transfer(target.id)}
        />
      </>
    );
  if (choosing)
    return (
      <>
        <div className="people-portraits" role="group" aria-label="Вибрати групу">
          {targets.map((person, index) => (
            <button
              key={person.id}
              type="button"
              className="person-choice"
              onClick={() => select(person)}
            >
              <Portrait photo={person.portrait} />
              <span>{person.name}</span>
              <span className="people-count">
                № {index + 1} · {person.count} фото
              </span>
            </button>
          ))}
        </div>
        <button type="button" className="secondary" onClick={() => choose(false)}>
          Скасувати
        </button>
      </>
    );
  return (
    <form
      className="form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        if (!saving && name.trim()) nameGroup(name.trim());
      }}
    >
      <label>
        {group ? 'Ім’я для всієї групи' : 'Ім’я для нової групи'}
        <input
          maxLength={100}
          autoComplete="off"
          disabled={saving}
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <button disabled={saving || !name.trim()}>
        {group ? 'Зберегти ім’я' : 'Створити окрему групу'}
      </button>
      {targets.length > 0 && (
        <button type="button" disabled={saving} className="secondary" onClick={() => choose(true)}>
          {group ? 'Об’єднати з іншою групою' : 'Перенести до іншої групи'}
        </button>
      )}
    </form>
  );
}
