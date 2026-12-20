import { api, setPlatformAuth, Session } from './api';

export const sessionStorageKey = 'gugum-session';
export async function readSession() {
  const mode = await api.authMode();
  if (mode.mode !== 'local' && mode.mode !== 'platform')
    throw new Error('Unknown authentication mode');
  setPlatformAuth(mode.mode === 'platform');
  const existing =
    mode.mode === 'platform'
      ? await api.currentUser()
      : (() => {
          const stored = localStorage.getItem(sessionStorageKey);
          return stored ? (JSON.parse(stored) as Session) : null;
        })();

  return { mode, existing };
}
export { endDeviceSession } from './api';
