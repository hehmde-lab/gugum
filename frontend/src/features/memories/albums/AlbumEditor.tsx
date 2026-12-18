import { useState, useEffect, useRef } from 'react';
import { Dialog } from '../../../shared/Dialog';
import { ShellIcon, ShellMenu } from '../ShellMenu';
import { DeleteIcon } from '../icons';
import type { AlbumEditor } from './useAlbumEditor';
import './editor.css';

export function AlbumEditMenu({ editor }: { editor: AlbumEditor }) {
  const page = useRef<HTMLDivElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editor.mode) page.current?.querySelector('button')?.focus();
    wasEditing.current = !!editor.mode;
  }, [editor.mode]);
  return (
    <div className="album-page-editor" ref={page}>
      <ShellMenu
        floating
        className="album-menu"
        label="Редагувати альбом"
        trigger={<ShellIcon name="edit" />}
      >
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => editor.open('cover')}>
          <ShellIcon name="IMAGE" />
          Змінити обкладинку
        </button>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => editor.open('rename')}>
          <ShellIcon name="edit" />
          Змінити назву
        </button>
        <button
          type="button"
          role="menuitem"
          className="danger-link"
          tabIndex={-1}
          onClick={() => editor.open('delete')}
        >
          <DeleteIcon />
          Видалити альбом
        </button>
      </ShellMenu>
    </div>
  );
}

export function AlbumEditDialog({ editor }: { editor: AlbumEditor }) {
  const { editable, mode } = editor;
  if (!editable || !mode || mode === 'cover') return null;
  return <AlbumForm editor={editor} albumName={editable.name} deleting={mode === 'delete'} />;
}

function AlbumForm({
  editor,
  albumName,
  deleting,
}: {
  editor: AlbumEditor;
  albumName: string;
  deleting: boolean;
}) {
  const [name, setName] = useState(albumName);
  const { close, save, saving, failure } = editor;
  return (
    <Dialog title={deleting ? 'Видалити альбом?' : 'Змінити назву альбому'} onClose={close}>
      <form
        className="form-stack dialog-form album-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (deleting || name.trim()) void save(deleting ? 'delete' : { name: name.trim() });
        }}
      >
        {deleting ? (
          <p>
            Альбом «{albumName}» буде видалено. Спогади залишаться в інших альбомах. Ті, що були
            лише тут, перейдуть до розділу «Спогади без альбому».
          </p>
        ) : (
          <label>
            Назва альбому
            <input
              required
              autoFocus
              value={name}
              maxLength={255}
              disabled={saving}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
        )}
        {failure && (
          <p role="alert" className="form-error">
            {failure}
          </p>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="secondary"
            autoFocus={deleting}
            disabled={saving}
            onClick={close}
          >
            Скасувати
          </button>
          <button
            type="submit"
            className={deleting ? 'danger-button' : undefined}
            disabled={saving || (!deleting && !name.trim())}
          >
            {deleting
              ? saving
                ? 'Видаляємо…'
                : 'Видалити альбом'
              : saving
                ? 'Зберігаємо…'
                : 'Зберегти'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function CoverPrompt({ editor }: { editor: AlbumEditor }) {
  return (
    <>
      <div className="cover-prompt">
        <strong role="status">
          {editor.saving
            ? 'Зберігаємо обкладинку…'
            : `Оберіть обкладинку альбому «${editor.album?.name}»`}
        </strong>
        <button
          type="button"
          className="secondary"
          autoFocus
          disabled={editor.saving}
          onClick={editor.close}
        >
          Скасувати
        </button>
      </div>
      {editor.failure && (
        <p role="alert" className="form-error">
          {editor.failure}
        </p>
      )}
    </>
  );
}
