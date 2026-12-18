import { useEffect, useRef, useState } from 'react';
import { api, Album, ApiError } from '../../api';
import { DialogProps } from './dialogs';
import { isMedia, MediaSelection } from './MediaPicker';
import { useDuplicateCheck } from './duplicates/useDuplicateCheck';
import { Plan } from './duplicates/plan';
import { uploadBatch, UploadBatch } from './uploadBatch';

export type UploadDialogProps = DialogProps & {
  albums: Album[];
  loadAlbums: (collectionId: number) => Promise<Album[]>;
  revalidateVisibleData: (collectionId: number) => void;
  loadMemories: (collectionId: number, preserveError?: boolean) => Promise<void>;
  showSavedMemories: (id: number) => void;
  memoryAlbumChoice: number | 'NEW';
  setMemoryAlbumChoice: (id: number | 'NEW') => void;
};

export function useUploadForm(props: UploadDialogProps) {
  const { selected, session, saving, setError, memoryAlbumChoice, setMemoryAlbumChoice } = props;
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selection, setSelection] = useState<MediaSelection>({});
  const { files, scanning } = selection;
  const [skipped, setSkipped] = useState<{ expired: string[]; rejected: string[] }>();

  const [newAlbumName, setNewAlbumName] = useState('');
  const check = useDuplicateCheck();
  const blocked = saving || scanning || files?.length === 0 || !!skipped || !!check.result;
  const [total, setTotal] = useState<number>();
  const batch = useRef<UploadBatch>();
  const createdAlbum = useRef<{ name: string; id: number }>();
  const active = useRef<AbortController>();
  const [completed, setCompleted] = useState<number>();
  const [paused, setPaused] = useState(false);
  useEffect(() => () => active.current?.abort(), []);
  function pauseUpload() {
    active.current?.abort();
    setPaused(true);
  }
  function reset() {
    check.clear();
    setTotal(undefined);
    batch.current = undefined;
    createdAlbum.current = undefined;
    setSkipped(undefined);
    setCompleted(undefined);
    setPaused(false);
    setTitle('');
    setDescription('');
    setSelection({});
    setNewAlbumName('');
  }
  function cancelUpload() {
    if (active.current) return;
    reset();
    props.closeDialog();
  }

  async function createMemory(decision?: Plan | 'bypass') {
    if (!selected?.canContribute || blocked || active.current) return;
    if (!title.trim() || (memoryAlbumChoice === 'NEW' && !newAlbumName.trim())) {
      setError('Вкажіть назву спогаду й альбому.');
      return;
    }
    if (files?.some((file) => !isMedia(file))) {
      setError('До спогаду можна додавати лише зображення та відео.');
      return;
    }
    const empty = files?.find((file) => !file.size);
    if (empty) {
      setError(`Файл «${empty.name}» порожній. Оберіть непорожні файли.`);
      return;
    }
    const request = new AbortController();
    setPaused(false);
    active.current = request;
    props.setSaving(true);
    setError(undefined);
    let albumId = memoryAlbumChoice;
    const context = { session, collectionId: selected.id, signal: request.signal };
    try {
      if (files) {
        const current: UploadBatch = batch.current ??
          check.review?.batch ?? { items: files.map((file) => ({ file })) };
        if (!(await check.prepare(context, current, decision)) || request.signal.aborted) return;
        if (current.items.every((item) => item.skipped === 'duplicate')) {
          reset();
          props.setActiveDialog(undefined);
          return;
        }
        batch.current = current;
        setTotal(
          current.items.filter((item) => item.skipped !== 'duplicate' && !item.link && !item.linked)
            .length,
        );
        setCompleted(current.items.filter((item) => item.complete).length);
      }
      if (albumId === 'NEW') {
        if (createdAlbum.current?.name !== newAlbumName) {
          const album = await api.createAlbum(session, selected.id, newAlbumName, '');
          createdAlbum.current = { id: album.id, name: newAlbumName };
        }
        albumId = createdAlbum.current.id;
      }
      if (request.signal.aborted) return;

      let result;
      if (!batch.current) {
        await api.createMemory(
          session.accessToken,
          selected.id,
          title,
          description || undefined,
          albumId,
        );
      } else {
        result = await uploadBatch(
          batch.current,
          session,
          selected.id,
          { title, description: description || undefined, albumId },
          request.signal,
          setCompleted,
        );
      }
      if (request.signal.aborted) return;
      const showNotice = batch.current && (await check.finish(context, batch.current));
      if (request.signal.aborted) return;
      if (result && (result.rejected.length || result.expired.length)) {
        setSkipped(result);
      } else if (!showNotice) {
        reset();
        setMemoryAlbumChoice('NEW');
        props.setActiveDialog(undefined);
      }
      if (!result || result.completed || result.linked) props.showSavedMemories(albumId);
      props.revalidateVisibleData(selected.id);
      try {
        await props.loadAlbums(selected.id);
      } catch (reason) {
        if (!request.signal.aborted || (reason instanceof ApiError && reason.sessionInvalid))
          props.handleRequestError(reason, 'Спогади збережено, але не вдалося оновити альбоми.');
      }
    } catch (reason) {
      if (!request.signal.aborted || (reason instanceof ApiError && reason.sessionInvalid)) {
        const denied =
          reason instanceof ApiError &&
          (reason.sessionInvalid || reason.status === 403 || reason.status === 401);
        if (
          !denied &&
          albumId !== 'NEW' &&
          batch.current?.items.some((item) => item.complete || item.linked)
        )
          props.showSavedMemories(albumId);
        props.handleRequestError(
          reason instanceof ApiError ? reason : undefined,
          'Не вдалося зберегти спогад. Перевірте з’єднання й спробуйте ще раз.',
        );
        if (!denied) await props.loadMemories(selected.id, true);
      }
    } finally {
      active.current = undefined;
      props.setSaving(false);
    }
  }
  return {
    check,
    total,
    cancelCheck: () => active.current?.abort(),
    title,
    setTitle,
    description,
    setDescription,
    newAlbumName,
    setNewAlbumName,
    selection,
    setSelection,
    createMemory,
    cancelUpload,
    pauseUpload,
    paused,
    completed,
    skipped,
    blocked,
  };
}
