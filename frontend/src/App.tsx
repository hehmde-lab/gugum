import { useCallback, useEffect, useState } from 'react';
import type { AuthMode, Session } from './api';
import { Workspace } from './features/memories';
import { sessionStorageKey, readSession } from './session';
import { AppHub } from './features/hub';
import { Admin } from './features/admin';
import { Login } from './features/login';
import { AppArea, SavedNavigation } from './shared/navigation';

const navigationStorageKey = 'gugum-navigation';
const appBasePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const appPath = (suffix = '') => `${appBasePath}${suffix}` || '/';
const isAdminLocation = () => window.location.pathname.replace(/\/$/, '') === appPath('/admin');
function readSavedNavigation(email: string | undefined): SavedNavigation | undefined {
  if (!email) return undefined;
  try {
    const value = JSON.parse(
      sessionStorage.getItem(navigationStorageKey) ?? '',
    ) as Partial<SavedNavigation>;
    if (value.email !== email || (value.area !== 'HUB' && value.area !== 'MEMORIES'))
      return undefined;
    return {
      email,
      area: value.area,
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
  const [activeArea, setActiveArea] = useState<AppArea>('HUB');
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
        setActiveArea(
          existing?.role === 'OWNER' && isAdminLocation()
            ? 'ADMIN'
            : (readSavedNavigation(existing?.email)?.area ?? 'HUB'),
        );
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
    setActiveArea(nextSession.role === 'OWNER' && isAdminLocation() ? 'ADMIN' : 'HUB');
    setLoginNotice(undefined);
    setSession(nextSession);
  }
  function logout() {
    localStorage.removeItem(sessionStorageKey);
    sessionStorage.removeItem(navigationStorageKey);
    setActiveArea('HUB');
    setLoginNotice(undefined);
    setSession(null);
    if (authMode?.mode === 'platform' && authMode.logoutUrl)
      window.location.assign(authMode.logoutUrl);
  }
  const expireSession = useCallback(() => {
    localStorage.removeItem(sessionStorageKey);
    sessionStorage.removeItem(navigationStorageKey);
    setActiveArea('HUB');
    setLoginNotice('Сеанс завершився або доступ більше не дійсний. Увійдіть ще раз.');
    setSession(null);
  }, []);
  useEffect(() => {
    const applyLocation = () =>
      setActiveArea(
        session?.role === 'OWNER' && isAdminLocation()
          ? 'ADMIN'
          : (readSavedNavigation(session?.email)?.area ?? 'HUB'),
      );
    window.addEventListener('popstate', applyLocation);
    if (session && session.role !== 'OWNER' && isAdminLocation())
      window.history.replaceState(null, '', appPath());
    return () => window.removeEventListener('popstate', applyLocation);
  }, [session]);
  const openMemories = () => {
    if (!session) return;
    saveNavigation({ email: session.email, area: 'MEMORIES' });
    setActiveArea('MEMORIES');
  };
  const backToHub = () => {
    window.history.pushState(null, '', appPath());
    if (session) saveNavigation({ email: session.email, area: 'HUB' });
    setActiveArea('HUB');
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
  if (activeArea === 'ADMIN' && session.role === 'OWNER')
    return (
      <Admin
        session={session}
        platform={authMode.mode === 'platform'}
        onBackToHub={backToHub}
        onLogout={logout}
        onUnauthorized={expireSession}
      />
    );
  return activeArea === 'MEMORIES' ? (
    <Workspace
      key={session.email}
      session={session}
      platform={authMode.mode === 'platform'}
      initialNavigation={readSavedNavigation(session.email)}
      onLogout={logout}
      onUnauthorized={expireSession}
      onBackToHub={backToHub}
      onNavigationChange={saveNavigation}
    />
  ) : (
    <AppHub session={session} onOpenMemories={openMemories} onLogout={logout} />
  );
};
export default App;
