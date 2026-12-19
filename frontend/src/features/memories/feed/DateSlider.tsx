import { useRef, type PointerEvent } from 'react';
import type { Bounds } from './useDateBounds';

type Endpoint = keyof Bounds;
const day = 86_400_000;
const fields = ['from', 'to'] as const;
const numberOfDay = (value: string) => Date.parse(value) / day;
const isoDate = (value: number) => new Date(value * day).toISOString().slice(0, 10);
export const displayDate = (date: string) => date.split('-').reverse().join('.');

// Keep the two handles independently reachable even when both select the same day.
const separation = 26;

export function DateSlider({
  bounds,
  draft,
  onChange,
}: {
  bounds: Bounds;
  draft: Bounds;
  onChange: (field: Endpoint, date: string) => void;
}) {
  const handles = useRef<Partial<Record<Endpoint, HTMLInputElement>>>({});
  const drag = useRef<{ id: number; field: Endpoint; offset: number }>();
  const low = numberOfDay(bounds.from);
  const high = numberOfDay(bounds.to);
  const from = numberOfDay(draft.from || bounds.from);
  const to = numberOfDay(draft.to || bounds.to);
  const min = Math.min(low, from, to);
  const max = Math.max(high, from, to);
  const span = max - min;
  const start = span ? (Math.min(from, to) - min) / span : 0;
  const end = span ? (Math.max(from, to) - min) / span : 1;
  const position = {
    from: `calc((100% - ${separation}px) * ${start})`,
    to: `calc((100% - ${separation}px) * ${end} + ${separation}px)`,
  };
  function change(field: Endpoint, value: number) {
    const result =
      field === 'from' ? Math.max(min, Math.min(to, value)) : Math.min(max, Math.max(from, value));
    onChange(field, isoDate(result));
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || event.pointerId !== current.id) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - left - current.offset - (current.field === 'to' ? separation : 0);
    change(current.field, min + Math.round((x * span) / Math.max(1, width - separation)));
  }
  function begin(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - left;
    const first = start * (width - separation);
    const last = end * (width - separation) + separation;
    const field = x < (first + last) / 2 ? 'from' : 'to';
    const delta = x - (field === 'from' ? first : last);
    handles.current[field]?.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, field, offset: Math.abs(delta) < 14 ? delta : 0 };
    if (Math.abs(delta) >= 14) move(event);
  }
  return (
    <div className="date-slider">
      <div
        className="date-rail"
        onPointerDown={begin}
        onPointerMove={move}
        onLostPointerCapture={() => {
          drag.current = undefined;
        }}
      >
        <span
          className="date-fill"
          style={{ left: position.from, right: `calc(100% - ${position.to})` }}
        />
        {fields.map((field) => (
          <span key={field} className="date-thumb" style={{ left: position[field] }}>
            <input
              ref={(node) => {
                handles.current[field] = node ?? undefined;
              }}
              type="range"
              aria-label={field === 'from' ? 'Початкова дата' : 'Кінцева дата'}
              aria-valuetext={displayDate(draft[field] || bounds[field])}
              min={field === 'from' ? min : Math.min(from, to)}
              max={field === 'from' ? Math.max(from, to) : max}
              value={field === 'from' ? from : to}
              onKeyDown={(event) => {
                if (event.key === 'Delete' || event.key === 'Backspace') {
                  event.preventDefault();
                  onChange(field, '');
                }
              }}
              onChange={(event) => change(field, event.target.valueAsNumber)}
            />
          </span>
        ))}
      </div>
      <div className="date-labels">
        {fields.map((field) => (
          <label
            key={field}
            className="date-label"
            style={{
              left: position[field],
              marginTop:
                field === 'to'
                  ? `clamp(0px, (116px - (${position.to} - ${position.from})) * 10, 32px)`
                  : undefined,
            }}
          >
            <span aria-hidden="true">{displayDate(draft[field] || bounds[field])}</span>
            <input
              type="date"
              aria-label={field === 'from' ? 'Від' : 'До'}
              name={field}
              max="9999-12-31"
              value={draft[field]}
              onChange={(event) => onChange(field, event.target.value)}
            />
          </label>
        ))}
      </div>
    </div>
  );
}
