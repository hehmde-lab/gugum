import { useAccountName } from '../../shared/accountNames';
import { ReactNode, useContext } from 'react';
import { PhoneAction } from '../../shared/PhoneAction';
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
  const mobile = useContext(PhoneAction);
  const Action = mobile?.Action;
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
            {mobile && (
              <button type="button" role="menuitem" tabIndex={-1} onClick={mobile.switchApp}>
                <ShellIcon name="ALL" />
                Застосунки
              </button>
            )}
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
          {selected?.phone && Action && (
            <Action key={selected.id} collectionId={selected.id} onRefresh={onRefresh} />
          )}
          {selected?.canManage && !selected.phone && (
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
          {platform && !Action && (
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
