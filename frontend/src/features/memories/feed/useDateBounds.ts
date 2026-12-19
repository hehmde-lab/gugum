import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { request, Session, uploadHeaders } from '../../../api';
import { BrowseCache, isAccessFailure } from '../useBrowseCache';

export type Bounds = { from: string; to: string };
type Snapshot = {
  collectionId: number;
  session: Session;
  zone: string;
  bounds: Bounds | null;
  failed?: boolean;
};

function validDay(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().startsWith(value)
  );
}

async function readBounds(
  session: Session,
  collectionId: number,
  zone: string,
  signal: AbortSignal,
) {
  const data = await request<{ from: unknown; to: unknown }>(
    `/api/collections/${collectionId}/memories/date-bounds?zone=${encodeURIComponent(zone)}`,
    { signal, headers: uploadHeaders(session) },
    session.accessToken,
  );
  const { from, to } = data;
  if (from === null && to === null) return null;
  if (!validDay(from) || !validDay(to) || from > to) throw new Error('Некоректні дати.');
  return { from, to };
}

export function useDateBounds(
  session: Session,
  collectionId: number | undefined,
  { accessRevision, handleRequestError }: BrowseCache,
) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  const pending = useRef<AbortController>();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  // A denial from any collection read invalidates this response without requesting it again.
  useLayoutEffect(
    () => () => {
      pending.current?.abort();
      setSnapshot(undefined);
    },
    [accessRevision],
  );
  useEffect(() => {
    if (!collectionId) return;
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    readBounds(session, collectionId, zone, signal)
      .then((bounds) => {
        if (!signal.aborted) setSnapshot({ collectionId, session, zone, bounds });
      })
      .catch((reason: unknown) => {
        if (signal.aborted) return;
        if (isAccessFailure(reason)) handleRequestError(reason, 'Немає доступу до колекції.');
        else setSnapshot({ collectionId, session, zone, bounds: null, failed: true });
      });
    return () => controller.abort();
  }, [session, collectionId, revision, zone, handleRequestError]);
  const current =
    snapshot &&
    snapshot.session === session &&
    snapshot.collectionId === collectionId &&
    snapshot.zone === zone
      ? snapshot
      : undefined;
  return { bounds: current?.bounds, failed: current?.failed, zone, refresh };
}
