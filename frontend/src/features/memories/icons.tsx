export function CollectionIcon() {
  return (
    <svg className="collection-icon" viewBox="0 0 36 36" aria-hidden="true">
      <rect
        x="4"
        y="6"
        width="24"
        height="23"
        rx="3"
        fill="#f4c895"
        transform="rotate(-12 16 17.5)"
      />
      <rect x="8" y="9" width="25" height="22" rx="3" fill="var(--print)" />
      <path d="m8 24 7-7 6 6 4-4 8 7" />
      <circle cx="25" cy="14" r="2.3" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5" />
    </svg>
  );
}

export function DeleteIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7" />
    </svg>
  );
}

export function RestoreIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 8V3m0 0h5M5 3l4.2 4.2A7 7 0 1 1 5.8 13" />
      <path d="M12 8v4l2.5 1.5" />
    </svg>
  );
}

export function EraserIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m14.8 4.2 5 5a2 2 0 0 1 0 2.8l-6.5 6.5H6.2L3.5 15.8a2 2 0 0 1 0-2.8l8.5-8.8a2 2 0 0 1 2.8 0Z" />
      <path d="m8.7 18.5 5.2-5.2M12 21h8" />
    </svg>
  );
}

export function DeletedMemoriesIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5" />
      <circle cx="7.5" cy="10" r="1.3" />
      <path d="m3 18 5-4 4 3 4-4 5 5M22 11a6 6 0 0 0-6-6h-5m4-4-4 4 4 4" />
    </svg>
  );
}

export function DuplicateIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="8" y="7" width="11" height="13" rx="2" />
      <path d="M16 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3" />
    </svg>
  );
}

export function ExpandIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {expanded ? (
        <path d="M4 4l6 6M4 10h6V4m10 16-6-6m6 0h-6v6" />
      ) : (
        <path d="M10 4H4v6m0-6 6 6M14 20h6v-6m0 6-6-6" />
      )}
    </svg>
  );
}

export function ClearSelectionIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m7 7 10 10M17 7 7 17" />
    </svg>
  );
}

export function SelectAllIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="m7.5 12 3 3 6-6" />
    </svg>
  );
}

export function AlbumMembershipIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h4l1.6 2h6.9a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2Z" />
      <path d="M12 10v6m-3-3h6" />
    </svg>
  );
}

export function MediaUploadIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 15V3m0 0L7.5 7.5M12 3l4.5 4.5M5 13.5v5.25c0 .69.56 1.25 1.25 1.25h11.5c.69 0 1.25-.56 1.25-1.25V13.5M4 13.5h16" />
    </svg>
  );
}

export function LogoutIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M13 4H6.5A1.5 1.5 0 0 0 5 5.5v13A1.5 1.5 0 0 0 6.5 20H13M12 12h8m0 0-3-3m3 3-3 3" />
    </svg>
  );
}

export function AccessIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 20v-1.5A4.5 4.5 0 0 1 8 14h2a4.5 4.5 0 0 1 4.5 4.5V20M16 5.5a2.5 2.5 0 0 1 0 5M17 14.25A4 4 0 0 1 20.5 18v2" />
    </svg>
  );
}

export function AddMemoryIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18 2v6m-3-3h6" />
      <circle cx="8" cy="9" r="1.3" />
      <path d="m3 17 5-4 4 3 4-5 5 6" />
    </svg>
  );
}
