import { useState } from 'react';
import { Person } from './peopleApi';
import { Portrait } from './PeopleDialog';
type NameChoice = { action: 'CONFIRM'; personId: string } | { action: 'NAME'; name: string };
type Props = {
  people: Person[];
  currentId?: string;
  personId: string;
  choose: (id: string) => void;
  saving: boolean;
  back?: () => void;
  save: (choice: NameChoice) => void;
};
export function NameForm({ people, currentId, personId, choose, saving, back, save }: Props) {
  const [name, setName] = useState('');
  const person = people.find((p) => p.id === personId);
  return (
    <form
      className="form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        if (saving || (!personId && !name.trim())) return;
        save(personId ? { action: 'CONFIRM', personId } : { action: 'NAME', name: name.trim() });
      }}
    >
      {back && (
        <button type="button" className="secondary" disabled={saving} onClick={back}>
          До варіантів збігу
        </button>
      )}
      <ConfirmedNames
        people={people}
        currentId={currentId}
        personId={personId}
        choose={choose}
        saving={saving}
      />
      {!person && (
        <label>
          Нове ім’я в цій колекції
          <input
            maxLength={100}
            autoComplete="off"
            disabled={saving}
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      )}
      <button disabled={saving || (!person && !name.trim())}>Зберегти позначку</button>
    </form>
  );
}
function ConfirmedNames({
  people,
  currentId,
  personId,
  choose,
  saving,
}: {
  people: Person[];
  currentId?: string;
  personId: string;
  choose: (id: string) => void;
  saving: boolean;
}) {
  if (!people.length) return null;
  return (
    <div className="people-portraits" role="group" aria-label="Підтверджені імена в цій категорії">
      {people.map((p, index) => (
        <button
          type="button"
          className="person-choice"
          aria-pressed={personId === p.id}
          key={p.id}
          disabled={saving || currentId === p.id}
          onClick={() => choose(personId === p.id ? '' : p.id)}
        >
          <Portrait photo={p.portrait} />
          {p.name}
          <span className="people-count">№ {index + 1}</span>
        </button>
      ))}
    </div>
  );
}
