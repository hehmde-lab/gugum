import { useRef, useState } from 'react';
import type { DateRange } from '../../../api';
import type { Navigation } from '../useCollectionNavigation';
import { DateSlider, displayDate } from './DateSlider';
import type { Bounds } from './useDateBounds';
import './date-filter.css';

function describe(value?: Bounds, bounds?: Bounds | null) {
  const from = value?.from || bounds?.from;
  const to = value?.to || bounds?.to;
  if (from && to && from <= to) return displayDate(from) + ' – ' + displayDate(to);
  if (value?.from) return 'від ' + displayDate(value.from);
  if (value?.to) return 'до ' + displayDate(value.to);
  return '';
}

export function DateFilter({
  navigation,
}: {
  navigation: Pick<Navigation, 'calendar' | 'range' | 'setRange'>;
}) {
  const {
    range: value,
    setRange,
    calendar: { bounds, failed, zone, refresh },
  } = navigation;
  const trigger = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState<Bounds>();
  const [invalid, setInvalid] = useState(false);
  const summary = describe(draft ?? value, bounds);
  function close() {
    setDraft(undefined);
    setInvalid(false);
    trigger.current?.focus();
  }
  function apply(range?: DateRange) {
    setRange(range);
    close();
  }
  function edit(field: keyof Bounds, date: string) {
    setInvalid(false);
    setDraft((current) => current && { ...current, [field]: date });
  }
  return (
    <div
      className="date-filter"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && draft) close();
      }}
    >
      <button
        type="button"
        ref={trigger}
        aria-label="Дата створення"
        aria-description={summary}
        aria-expanded={!!draft}
        onClick={() =>
          draft ? close() : setDraft({ from: value?.from ?? '', to: value?.to ?? '' })
        }
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M7 3v4m10-4v4M3 10h18M7 14h2m2 0h2m2 0h2M7 17h2m2 0h2" />
        </svg>
        {summary}
      </button>
      {value && (
        <button type="button" onClick={() => apply()} aria-label="Очистити фільтр дат">
          ×
        </button>
      )}
      {draft && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const { from, to } = draft;
            if (from && to && from > to) {
              setInvalid(true);
              return;
            }
            apply(from || to ? { from, to, zone } : undefined);
          }}
        >
          {bounds ? (
            <DateSlider bounds={bounds} draft={draft} onChange={edit} />
          ) : (
            <div className="date-manual">
              <label>
                Від
                <input
                  name="from"
                  type="date"
                  max="9999-12-31"
                  value={draft.from}
                  onChange={(e) => edit('from', e.target.value)}
                />
              </label>
              <label>
                До
                <input
                  name="to"
                  type="date"
                  max="9999-12-31"
                  value={draft.to}
                  onChange={(e) => edit('to', e.target.value)}
                />
              </label>
              {failed && (
                <button type="button" className="secondary" onClick={refresh}>
                  Оновити межі дат
                </button>
              )}
            </div>
          )}
          <button className="date-apply" type="submit">
            Застосувати
          </button>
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
