import { ReactNode, useEffect, useRef, useState } from 'react';
import { FacePhoto } from './peopleApi';

export function PeopleDialog({
  title,
  close,
  children,
  saving = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  saving?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (element.showModal) element.showModal();
    else element.open = true;
    return () => element.close?.();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      className="dialog people-dialog"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          if (!saving) close();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) close();
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) close();
      }}
    >
      <header className="dialog-header">
        <h2>{title}</h2>
        <button
          className="dialog-close"
          disabled={saving}
          aria-label="Закрити вікно"
          onClick={close}
        >
          ×
        </button>
      </header>
      <div className="dialog-form">{children}</div>
    </dialog>
  );
}

export function Portrait({ photo }: { photo: FacePhoto }) {
  const [ratio, setRatio] = useState(1);
  const scale = 1 / Math.max(photo.w * ratio, photo.h, 0.05) / 1.65;
  const width = Math.max(1, ratio, scale * ratio);
  const height = width / ratio;
  const left = Math.min(0, Math.max(1 - width, 0.5 - (photo.x + photo.w / 2) * width));
  const top = Math.min(0, Math.max(1 - height, 0.5 - (photo.y + photo.h / 2) * height));
  return (
    <span className="person-portrait">
      <img
        alt=""
        loading="lazy"
        src={photo.previewUrl}
        onLoad={({ currentTarget: image }) => setRatio(image.naturalWidth / image.naturalHeight)}
        style={{ width: width * 100 + '%', left: left * 100 + '%', top: top * 100 + '%' }}
      />
    </span>
  );
}

export function FaceImage({ photo, label }: { photo: FacePhoto; label: string }) {
  return (
    <figure className="face-image">
      <div>
        <img src={photo.previewUrl} alt={label} />
        <span
          style={{
            left: photo.x * 100 + '%',
            top: photo.y * 100 + '%',
            width: photo.w * 100 + '%',
            height: photo.h * 100 + '%',
          }}
        />
      </div>
      <figcaption>{label}</figcaption>
    </figure>
  );
}

export function LoadState({ failure, retry }: { failure?: string; retry: () => void }) {
  return failure ? (
    <p role="alert">
      {failure}{' '}
      <button className="secondary" onClick={retry}>
        Повторити
      </button>
    </p>
  ) : (
    <p role="status">Завантажуємо…</p>
  );
}

export function ConfirmAction({
  title,
  description,
  action,
  saving,
  cancel,
}: {
  title: string;
  description: string;
  action: () => void;
  saving: boolean;
  cancel: () => void;
}) {
  return (
    <>
      <p>{description}</p>
      <div className="dialog-actions">
        <button autoFocus className="secondary" onClick={cancel} disabled={saving}>
          Скасувати
        </button>
        <button className="danger-button" disabled={saving} onClick={action}>
          {title}
        </button>
      </div>
    </>
  );
}
