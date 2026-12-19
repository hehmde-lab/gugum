import { useEffect, useState } from 'react';
import { api, DeletedPage, Session } from '../../../api';
import { isAccessFailure } from '../useBrowseCache';

export function useTrashPage(
  session: Session,
  collectionId: number,
  denied: (reason: unknown) => void,
  onLoad: (page: DeletedPage) => void,
) {
  const [target, setTarget] = useState({ page: 0 });
  const [response, setResponse] = useState<{ target: typeof target; data?: DeletedPage }>();
  useEffect(() => {
    const controller = new AbortController();
    api
      .listDeletedMemories(session, collectionId, target.page, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        const last = Math.max(0, Math.ceil(data.totalItems / data.size) - 1);
        if (target.page > last) setTarget({ page: last });
        else {
          onLoad(data);
          setResponse({ target, data });
        }
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        if (isAccessFailure(reason)) denied(reason);
        else setResponse({ target });
      });
    return () => controller.abort();
  }, [session, collectionId, denied, target, onLoad]);
  const loading = response?.target !== target;
  return {
    loading,
    data: loading ? undefined : response?.data,
    navigate: (page = target.page) => setTarget({ page }),
  };
}
