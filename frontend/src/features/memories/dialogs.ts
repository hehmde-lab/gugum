import { useCallback, useState } from 'react';
import { Collection, Session } from '../../api';

export type ActiveDialog =
  | 'MEMORY'
  | 'ALBUM'
  | 'COLLECTION'
  | 'ACCESS'
  | 'DELETED_MEMORIES'
  | 'DELETE_MEMORY'
  | 'DELETE_MEMORY_FROM_ALBUM'
  | 'DELETE_MEMORIES'
  | 'DELETE_ACCESS'
  | 'ALBUM_MEMBERSHIP'
  | 'BULK_ALBUM_MEMBERSHIP'
  | 'PERMANENTLY_DELETE_MEMORY'
  | 'PERMANENTLY_DELETE_MEMORIES'
  | undefined;

export type DialogProps = {
  activeDialog: ActiveDialog;
  setActiveDialog: (dialog: ActiveDialog) => void;
  closeDialog: () => void;
  saving: boolean;
  setSaving: (saving: boolean) => void;
  error?: string;
  setError: (error?: string) => void;
  handleRequestError: (reason: unknown, fallback: string) => void;
  selected?: Collection;
  session: Session;
};

export function useCollectionDialog(selected?: Collection) {
  const scope = `${selected?.id}:${selected?.canContribute}:${selected?.canManage}`;
  const [dialog, setDialog] = useState<{ scope: string; name?: ActiveDialog }>({ scope });
  // A late response can change the selected collection or its permissions under an open form.
  if (dialog.scope !== scope) setDialog({ scope });
  const setActiveDialog = useCallback(
    (name: ActiveDialog) =>
      setDialog((current) => (current.scope === scope ? { scope, name } : current)),
    [scope],
  );
  return { scope, activeDialog: dialog.name, setActiveDialog };
}
