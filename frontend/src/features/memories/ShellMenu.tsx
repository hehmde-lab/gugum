import { createPortal } from 'react-dom';
import {
  useLayoutEffect,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

function positionMenu(panel: HTMLDivElement, anchor: HTMLButtonElement, dismiss: () => void) {
  const box = anchor.getBoundingClientRect();
  if (
    box.bottom < 0 ||
    box.top > window.innerHeight ||
    box.right < 0 ||
    box.left > window.innerWidth
  ) {
    dismiss();
    return;
  }
  const margin = 8;
  const left = Math.max(
    margin,
    Math.min(box.right - panel.offsetWidth, window.innerWidth - panel.offsetWidth - margin),
  );
  const below = box.bottom + margin;
  const top =
    below + panel.offsetHeight <= window.innerHeight - margin
      ? below
      : Math.max(margin, box.top - panel.offsetHeight - margin);
  panel.style.left = left + 'px';
  panel.style.top = top + 'px';
}

export function ShellMenu({
  className,
  label,
  heading,
  floating = false,
  trigger,
  children,
}: {
  className: string;
  label: string;
  heading?: string;
  floating?: boolean;
  trigger: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const initialFocus = useRef<'first' | 'last' | 'selected'>('selected');

  useLayoutEffect(() => {
    const panel = menu.current;
    const anchor = toggle.current;
    if (!open || !floating || !panel || !anchor) return;
    const position = () => positionMenu(panel, anchor, () => setOpen(false));
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open, floating]);

  useEffect(() => {
    if (!open) return;
    const panel = menu.current;
    const items = panel?.querySelectorAll<HTMLButtonElement>('button:enabled');
    if (items?.length) {
      const current = panel?.querySelector<HTMLButtonElement>('[aria-checked="true"]');
      const edge = initialFocus.current === 'last' ? items[items.length - 1] : items[0];
      (initialFocus.current === 'selected' && current ? current : edge).focus();
    }
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node) && !panel?.contains(event.target as Node))
        setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  function close() {
    setOpen(false);
    toggle.current?.focus();
  }

  function handleKeys(event: KeyboardEvent) {
    // Let Tab continue from the card, rather than from the portal at the end of the document.
    if (event.key === 'Tab' && open && floating) {
      close();
      return;
    }
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      close();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    if (!menu.current) {
      initialFocus.current = event.key === 'ArrowUp' || event.key === 'End' ? 'last' : 'first';
      setOpen(true);
      return;
    }
    const items = Array.from(menu.current.querySelectorAll<HTMLButtonElement>('button:enabled'));
    const index = items.indexOf(event.target as HTMLButtonElement);
    if (event.key === 'Home') items[0]?.focus();
    else if (event.key === 'End') items[items.length - 1]?.focus();
    else {
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      items[(index + delta + items.length) % items.length]?.focus();
    }
  }

  const button = (
    <button
      ref={toggle}
      type="button"
      className="menu-trigger"
      aria-label={label}
      title={label}
      aria-haspopup="menu"
      aria-controls={open ? menuId : undefined}
      aria-expanded={open}
      onClick={() => {
        initialFocus.current = 'selected';
        setOpen(!open);
      }}
    >
      {trigger}
    </button>
  );

  const panel = open && (
    <div
      ref={menu}
      role="menu"
      className={floating ? 'menu-panel floating-menu' : 'menu-panel'}
      id={menuId}
      aria-label={label}
      onClick={(event) => {
        if ((event.target as Element).closest('button')) close();
      }}
    >
      {children}
    </div>
  );

  return (
    <div
      ref={root}
      className={`shell-menu ${className}`}
      onKeyDown={handleKeys}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget) &&
          !menu.current?.contains(event.relatedTarget)
        )
          setOpen(false);
      }}
    >
      {heading ? <h1 aria-label={heading}>{button}</h1> : button}
      {floating && panel ? createPortal(panel, document.body) : panel}
    </div>
  );
}

const paths = {
  lock: 'M6 10h12q2 0 2 2v8q0 2-2 2H6q-2 0-2-2v-8q0-2 2-2ZM7 10V7a5 5 0 0 1 10 0v3M12 15v2',
  edit: 'M15 5l4 4M4 16 17 3a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-5 1z',
  home: 'm2 11 9-8a1.5 1.5 0 0 1 2 0l9 8M5 9v10a2 2 0 0 0 2 2h3v-7h4v7h3a2 2 0 0 0 2-2V9',
  down: 'm6 9 6 6 6-6',
  check: 'm4 13 5 5L20 6',
  plus: 'M12 4v16M4 12h16',
  refresh: 'M21 4v6h-6M3 20v-6h6M20 10a8.4 8.4 0 0 0-15-3M4 14a8.4 8.4 0 0 0 15 3',
  ALL: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  IMAGE: 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l6-6 9 10M12 14l3-3 6 6M16 7h.01',
  VIDEO: 'M5 5h9q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Zm11 5 6-4v12l-6-4',
};

export function ShellIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
