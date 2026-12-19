import { useRef, useState } from 'react';
import type { DateRange } from '../../../api';
import './date-filter.css';

function describe({ from, to }: DateRange) {
  const date = (value: string) => value.split('-').reverse().join('.');
  if (from && to) return date(from) + ' – ' + date(to);
  return from ? 'від ' + date(from) : 'до ' + date(to);
}

export function DateFilter({
  value,
  onChange,
}: {
  value?: DateRange;
  onChange: (range?: DateRange) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [invalid, setInvalid] = useState(false);
  function close() {
    setOpen(false);
    setInvalid(false);
    trigger.current?.focus();
  }
  function apply(range?: DateRange) {
    onChange(range);
    close();
  }
  return (
    <div className="date-filter">
      <button
        type="button"
        ref={trigger}
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M7 3v4m10-4v4M3 10h18M7 14h2m2 0h2m2 0h2M7 17h2m2 0h2" />
        </svg>
        Дата створення{value && ' · ' + describe(value)}
      </button>
      {value && (
        <button type="button" onClick={() => apply()} aria-label="Очистити фільтр дат">
          ×
        </button>
      )}
      {open && (
        <form
          onKeyDown={(event) => {
            if (event.key === 'Escape') close();
          }}
          onChange={() => setInvalid(false)}
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const from = String(data.get('from'));
            const to = String(data.get('to'));
            if (from && to && from > to) {
              setInvalid(true);
              return;
            }
            apply(
              from || to
                ? { from, to, zone: Intl.DateTimeFormat().resolvedOptions().timeZone }
                : undefined,
            );
          }}
        >
          <label>
            Від
            <input name="from" type="date" max="9999-12-31" defaultValue={value?.from} />
          </label>
          <label>
            До
            <input name="to" type="date" max="9999-12-31" defaultValue={value?.to} />
          </label>
          <button type="submit">Застосувати</button>
          <p className="muted">
            Обидві дати включно. Якщо дата створення невідома, враховуємо дату додавання.
          </p>
          {invalid && (
            <p className="form-error" role="alert">
              Кінцева дата має бути не раніше початкової.
            </p>
          )}
        </form>
      )}
    </div>
  );
}
