export function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="4" width="13.5" height="11.5" rx="2.1" />
      <circle cx="7.2" cy="7.7" r="1.15" />
      <path d="m5.4 13 3.25-3.1 2.25 2.05 2.2-2.1 2.1 2.15" />
      <path d="M18.5 10.5v7m0 0 2.65-2.65m-2.65 2.65-2.65-2.65" />
      <path d="M14.7 20h6.1" />
    </svg>
  );
}

export function DeleteIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="4" width="13.5" height="11.5" rx="2.1" />
      <circle cx="7.2" cy="7.7" r="1.15" />
      <path d="m5.4 13 3.25-3.1 2.25 2.05 2.2-2.1 2.1 2.15" />
      <path d="m15.2 16.1 5.3 5.3m0-5.3-5.3 5.3" />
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
      <path d="M4.5 7.5h15M9 3.5h6l1 2H8l1-2ZM6.5 7.5l.8 12h9.4l.8-12M10 11v5m4-5v5" />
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
        <>
          <path d="M9 4H4v5m0-5 6 6M15 20h5v-5m0 5-6-6" />
        </>
      ) : (
        <>
          <path d="M9 4H4v5m0-5 6 6M15 20h5v-5m0 5-6-6" transform="rotate(180 12 12)" />
        </>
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
      <rect x="3.5" y="5" width="13" height="12" rx="2" />
      <circle cx="7.5" cy="8.5" r="1" />
      <path d="m5.5 15 3.2-3 2.2 2 2-1.8 1.6 1.5M19 7v6m-3-3h6" />
    </svg>
  );
}
