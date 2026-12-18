import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, Collection } from '../../../api';
import { BrowseCache, isAccessFailure } from '../useBrowseCache';
import { peopleApi, PeopleSummary, Person } from './peopleApi';

type ErrorHandler = (reason: unknown) => void;

export function useResource<T>(
  read: (signal: AbortSignal) => Promise<T>,
  onError: ErrorHandler,
  version = 0,
) {
  const [snapshot, setSnapshot] = useState<{
    read: typeof read;
    version: number;
    value?: T;
    failure?: string;
  }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    read(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setSnapshot({ read, version, value });
      })
      .catch((reason) => {
        if (controller.signal.aborted) return;
        onError(reason);
        setSnapshot({ read, version, failure: 'Не вдалося завантажити дані.' });
      });
    return () => controller.abort();
  }, [read, attempt, onError, version]);
  const current = snapshot?.read === read && snapshot.version === version ? snapshot : undefined;
  return {
    data: current?.value,
    failure: current?.failure,
    retry: () => retry((n) => n + 1),
  };
}

export function usePeople(
  token: string,
  collection: Collection | undefined,
  albumId: number | undefined,
  { handleRequestError, accessRevision }: BrowseCache,
) {
  const id = collection && !collection.global ? collection.id : undefined;
  const api = useMemo(() => (id === undefined ? undefined : peopleApi(token, id)), [id, token]);
  const [filter, setFilter] = useState<{
    collectionId: number;
    person: Pick<Person, 'id' | 'name'> & { automatic: boolean };
  }>();
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((n) => n + 1), []);
  const clear = useCallback(() => setFilter(undefined), []);
  const handleFailure = useCallback(
    (reason: unknown) => {
      if (isAccessFailure(reason)) {
        clear();
        handleRequestError(reason, 'Немає доступу до колекції.');
      }
    },
    [clear, handleRequestError],
  );
  const [summary, setSummary] = useState<{
    api: NonNullable<typeof api>;
    albumId?: number;
    value: PeopleSummary;
  }>();
  const pending = useRef<AbortController>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    pending.current?.abort();
    clear();
    setFailed(!!accessRevision);
    setSummary(undefined);
  }, [id, accessRevision, clear]);
  useEffect(() => {
    if (!api) return;
    const controller = new AbortController();
    pending.current = controller;
    api
      .summary(controller.signal, albumId)
      .then((value) => {
        if (controller.signal.aborted) return;
        if (!value.enabled) clear();
        setSummary({ api, albumId, value });
        if (albumId === undefined)
          setFilter((current) =>
            [...value.people, ...value.categories].some(
              (person) => person.id === current?.person.id,
            )
              ? current
              : undefined,
          );
        setFailed(false);
      })
      .catch((reason) => {
        if (controller.signal.aborted) return;
        handleFailure(reason);
        setSummary(undefined);
        setFailed(true);
      });
    return () => controller.abort();
  }, [api, albumId, version, handleFailure, clear]);
  const data =
    summary && summary.api === api && summary.albumId === albumId ? summary.value : undefined;
  const active = filter && filter.collectionId === id ? filter.person : undefined;
  function select(person: Pick<Person, 'id' | 'name'>) {
    if (id !== undefined)
      setFilter({
        collectionId: id,
        person: { id: person.id, name: person.name, automatic: person.id.startsWith('category:') },
      });
  }
  return {
    api,
    albumId,
    data,
    active,
    select,
    clear,
    failed,
    refresh,
    refreshVersion: version,
    handleFailure,
    revision: data?.revision,
  };
}
export type People = ReturnType<typeof usePeople>;
export function useSave(onError: ErrorHandler) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<'conflict' | 'failed'>();
  async function save(action: () => Promise<void>, done: () => void) {
    setSaving(true);
    setError(undefined);
    try {
      await action();
      done();
    } catch (reason) {
      onError(reason);
      setError(reason instanceof ApiError && reason.status === 409 ? 'conflict' : 'failed');
    } finally {
      setSaving(false);
    }
  }
  const conflict = error === 'conflict';
  const failure = conflict
    ? 'Дані змінилися. Закрийте вікно й оновіть колекцію.'
    : error
      ? 'Не вдалося зберегти зміни. Спробуйте ще раз.'
      : undefined;
  return { saving, failure, save, conflict };
}
