import { ReactNode } from 'react';
import { Session, Collection } from '../../api';
import { Navigation } from './useCollectionNavigation';
import { ActiveDialog } from './dialogs';
import { DeletedMemoriesIcon, LogoutIcon, AccessIcon, AddMemoryIcon } from './icons';
import { CollectionSlider } from './CollectionSlider';
export function CollectionLayout({
  session,
  onBackToHub,
  onLogout,
  navigation,
  setActiveDialog,
  error,
  children,
}: {
  session: Session;
  onBackToHub: () => void;
  onLogout: () => void;
  navigation: Navigation;
  setActiveDialog: (dialog: ActiveDialog) => void;
  error?: string;
  children: ReactNode;
}) {
  const {
    collections,
    selected,
    selectedCollectionId,
    setSelectedCollectionId,
    loadingCollections: loading,
  } = navigation;
  return (
    <main className="workspace">
      <header className="app-header">
        <button
          type="button"
          className="workspace-icon-action hub-back-action"
          onClick={onBackToHub}
          aria-label="До сервісів"
          title="До сервісів"
        >
          ‹
        </button>
        <div className="app-brand">
          <img
            className="app-logo"
            src={`${import.meta.env.BASE_URL}favicon.svg`}
            alt="Логотип Gugum"
          />
          <h1>Сімейні спогади</h1>
        </div>
        <div className="account">
          <span>
            {session.email} · {session.role === 'OWNER' ? 'власник' : 'учасник'}
          </span>
          <button
            type="button"
            className="workspace-icon-action logout-action"
            onClick={onLogout}
            aria-label="Вийти"
            title="Вийти"
          >
            <LogoutIcon />
          </button>
        </div>
      </header>
      <section className="collection-layout">
        <aside className="collection-sidebar">
          <div className="section-heading">
            <h2>Колекції</h2>
            <button
              type="button"
              className="icon-button"
              onClick={() => setActiveDialog('COLLECTION')}
              aria-label="Створити колекцію"
            >
              +
            </button>
          </div>
          <CollectionSlider
            collections={collections}
            selectedCollectionId={selectedCollectionId}
            onSelect={setSelectedCollectionId}
          />
        </aside>
        <div className="collection-content">
          {!selected && !loading && error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {!selected && loading && <p className="muted">Завантажуємо колекції…</p>}
          {children}
        </div>
      </section>
    </main>
  );
}

export function CollectionActions({
  selected,
  setActiveDialog,
  onUpload,
}: {
  selected: Collection;
  setActiveDialog: (dialog: ActiveDialog) => void;
  onUpload: () => void;
}) {
  return (
    <>
      <section className="section-heading collection-title">
        <div>
          <p className="eyebrow">{selected.global ? 'Спільна колекція' : 'Колекція'}</p>
          <h2>{selected.name}</h2>
          {selected.description && <p className="muted">{selected.description}</p>}
        </div>
        {(selected.canManage || selected.canContribute) && (
          <div className="collection-title-actions">
            {selected.canContribute && (
              <button
                type="button"
                className="workspace-icon-action deleted-memories-action"
                onClick={() => setActiveDialog('DELETED_MEMORIES')}
                aria-label="Відкрити видалені спогади"
                title="Видалені спогади"
              >
                <DeletedMemoriesIcon />
              </button>
            )}
            {selected.canManage && (
              <button
                type="button"
                className="workspace-icon-action collection-access-button"
                onClick={() => setActiveDialog('ACCESS')}
                aria-label="Керувати доступом"
                title="Керувати доступом"
              >
                <AccessIcon />
              </button>
            )}
          </div>
        )}
      </section>
      {selected.canContribute && (
        <section className="action-banner">
          <div>
            <p className="eyebrow">Новий спогад</p>
            <h2>Збережіть момент</h2>
          </div>
          <button
            type="button"
            className="workspace-icon-action add-memory-action"
            onClick={onUpload}
            aria-label="Додати спогад"
            title="Додати спогад"
          >
            <AddMemoryIcon />
          </button>
        </section>
      )}
    </>
  );
}
