import { useCallback, useEffect, useState } from 'react';
import type { AuthMode, Session } from './api';
import { endDeviceSession } from './session';
import { Workspace } from './features/memories';
import { sessionStorageKey, readSession } from './session';
import { Admin } from './features/admin';
import { Login } from './features/login';
import type { SavedNavigation } from './shared/navigation';

const navigationStorageKey = 'gugum-navigation';
const appBasePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const appPath = (suffix = '') => `${appBasePath}${suffix}` || '/';
const isAdminLocation = () => window.location.pathname.replace(/\/$/, '') === appPath('/admin');
function readSavedNavigation(email: string): SavedNavigation | undefined {
  if (!email) return undefined;
  try {
    const value = JSON.parse(
      sessionStorage.getItem(navigationStorageKey) ?? '',
    ) as Partial<SavedNavigation> & { area?: unknown };
    if (value.email !== email || (value.area !== undefined && value.area !== 'MEMORIES'))
      return undefined;
    return {
      email,
      collectionId: typeof value.collectionId === 'number' ? value.collectionId : undefined,
      albumId: typeof value.albumId === 'number' ? value.albumId : undefined,
      memoryView: value.memoryView === 'ALL' ? 'ALL' : 'LATEST',
      mediaTypeFilter:
        value.mediaTypeFilter === 'IMAGE' || value.mediaTypeFilter === 'VIDEO'
          ? value.mediaTypeFilter
          : 'ALL',
      albumPage: typeof value.albumPage === 'number' && value.albumPage >= 0 ? value.albumPage : 0,
    };
  } catch {
    return undefined;
  }
}

function saveNavigation(navigation: SavedNavigation) {
  sessionStorage.setItem(navigationStorageKey, JSON.stringify(navigation));
}
const App = () => {
  const [session, setSession] = useState<Session | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>();
  const [authError, setAuthError] = useState<string>();
  const [adminPath, setAdminPath] = useState(isAdminLocation);
  const [loginNotice, setLoginNotice] = useState<string>();
  useEffect(() => {
    let cancelled = false;
    async function initialize() {
      try {
        const { mode, existing } = await readSession();
        if (cancelled) return;
        if (mode.mode === 'platform') localStorage.removeItem(sessionStorageKey);
        setAuthMode(mode);
        setSession(existing);
      } catch {
        if (!cancelled)
          setAuthError(
            'Не вдалося підтвердити обліковий запис. Оновіть сторінку або зверніться до адміністратора.',
          );
      }
    }
    void initialize();
    return () => {
      cancelled = true;
    };
  }, []);
  function login(nextSession: Session) {
    localStorage.setItem(sessionStorageKey, JSON.stringify(nextSession));
    sessionStorage.removeItem(navigationStorageKey);
    setLoginNotice(undefined);
    setSession(nextSession);
  }
  function logout() {
    endDeviceSession();
    localStorage.removeItem(sessionStorageKey);
    sessionStorage.removeItem(navigationStorageKey);
    setLoginNotice(undefined);
    setSession(null);
    if (authMode?.mode === 'platform' && authMode.logoutUrl)
      window.location.assign(authMode.logoutUrl);
  }
  const expireSession = useCallback(() => {
    localStorage.removeItem(sessionStorageKey);
    sessionStorage.removeItem(navigationStorageKey);
    setLoginNotice('Сеанс завершився або доступ більше не дійсний. Увійдіть ще раз.');
    setSession(null);
  }, []);
  useEffect(() => {
    const applyLocation = () => {
      if (session && session.role !== 'OWNER' && isAdminLocation())
        window.history.replaceState(null, '', appPath());
      setAdminPath(isAdminLocation());
    };
    applyLocation();
    window.addEventListener('popstate', applyLocation);
    return () => window.removeEventListener('popstate', applyLocation);
  }, [session]);
  const backToMemories = () => {
    window.history.pushState(null, '', appPath());
    setAdminPath(false);
  };
  if (authError)
    return (
      <main className="admin-space">
        <p role="alert">{authError}</p>
      </main>
    );
  if (!authMode)
    return (
      <main className="admin-space">
        <p>Перевіряємо обліковий запис…</p>
      </main>
    );
  if (!session && authMode.mode === 'platform')
    return (
      <main className="admin-space">
        <p role="alert">Сеанс завершився. Оновіть сторінку, щоб увійти знову.</p>
      </main>
    );
  if (!session) return <Login onLogin={login} notice={loginNotice} />;
  if (adminPath && session.role === 'OWNER')
    return (
      <Admin
        session={session}
        platform={authMode.mode === 'platform'}
        onBackToMemories={backToMemories}
        onLogout={logout}
        onUnauthorized={expireSession}
      />
    );
  return (
    <Workspace
      key={session.email}
      session={session}
      platform={authMode.mode === 'platform'}
      initialNavigation={readSavedNavigation(session.email)}
      onLogout={logout}
      onUnauthorized={expireSession}
      onNavigationChange={saveNavigation}
    />
  );
};
export default App;
