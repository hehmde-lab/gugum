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
