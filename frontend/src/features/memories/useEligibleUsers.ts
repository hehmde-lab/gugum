import { useEffect, useState } from 'react';
import { api, EligibleUser } from '../../api';
import type { DialogProps } from './dialogs';

export function useEligibleUsers(
  platform: boolean,
  { session, activeDialog, selected }: Pick<DialogProps, 'session' | 'activeDialog' | 'selected'>,
) {
  const [accessSubject, setAccessSubject] = useState('');
  const [eligibleUsers, setEligibleUsers] = useState<EligibleUser[]>([]);
  const [directoryError, setDirectoryError] = useState(false);
  const selectedCollectionId = selected?.id;
  useEffect(() => {
    if (!platform || activeDialog !== 'ACCESS' || !selectedCollectionId) return;
    let current = true;
    setEligibleUsers([]);
    setAccessSubject('');
    setDirectoryError(false);
    void api
      .listEligibleUsers(session.accessToken, selectedCollectionId)
      .then((result) => {
        if (current) setEligibleUsers(result);
      })
      .catch(() => {
        if (current) setDirectoryError(true);
      });
    return () => {
      current = false;
    };
  }, [platform, activeDialog, selectedCollectionId, session.accessToken]);
  return { accessSubject, setAccessSubject, eligibleUsers, directoryError };
}
