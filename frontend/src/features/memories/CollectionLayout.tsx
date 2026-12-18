import { useAccountName } from '../../shared/accountNames';
import { ReactNode } from 'react';
import { Session } from '../../api';
import { Navigation } from './useCollectionNavigation';
import { ActiveDialog } from './dialogs';
import { LogoutIcon, AccessIcon } from './icons';
import { ShellIcon, ShellMenu } from './ShellMenu';
import { CollectionSwitch } from './CollectionSwitch';

export function CollectionLayout({
  session,
  platform,
  onLogout,
  navigation,
  setActiveDialog,
  onRefresh,
  error,
  children,
}: {
  session: Session;
  platform: boolean;
  onLogout: () => void;
  navigation: Navigation;
  setActiveDialog: (dialog: ActiveDialog) => void;
  onRefresh: () => void;
  error?: string;
  children: ReactNode;
}) {
  const accountName = useAccountName();
  const { collections, selected, setSelectedCollectionId, loadingCollections } = navigation;
  return (
    <main className="workspace">
      <div className="family-shell">
        <header className="family-mast">
          <ShellMenu
            className="account-menu"
            label="Обліковий запис"
            trigger={<img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="Gugum" />}
          >
            <div className="account-summary">
              {accountName(session.email, session.subject)}
              <small>{session.role === 'OWNER' ? 'Власник' : 'Учасник'}</small>
            </div>
            {selected && (
              <button type="button" role="menuitem" tabIndex={-1} onClick={onRefresh}>
                <ShellIcon name="refresh" />
                Оновити видимі дані
              </button>
            )}
            <button type="button" role="menuitem" tabIndex={-1} onClick={onLogout}>
              <LogoutIcon />
              Вийти
            </button>
          </ShellMenu>
          <CollectionSwitch
            collections={collections}
            selected={selected}
            onSelect={setSelectedCollectionId}
            onCreate={() => setActiveDialog('COLLECTION')}
          />
          {selected?.canManage && (
            <button
              type="button"
              className="family-access"
              onClick={() => {
                void navigation.loadUsers();
                setActiveDialog('ACCESS');
              }}
              aria-label="Доступ до колекції"
              title="Керувати доступом"
            >
              <AccessIcon />
              <span>Доступ</span>
            </button>
          )}
          {platform && (
            <a
              className="family-home"
              href="/"
              aria-label="На головну Authentik"
              title="На головну Authentik"
            >
              <ShellIcon name="home" />
            </a>
          )}
        </header>
        {!selected && !loadingCollections && error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {!selected && loadingCollections && <p role="status">Завантажуємо колекції…</p>}
        {!selected && !loadingCollections && !error && (
          <button type="button" onClick={() => setActiveDialog('COLLECTION')}>
            Створити колекцію
          </button>
        )}
        {children}
      </div>
    </main>
  );
}
