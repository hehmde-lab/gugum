import type { AlbumEditor } from './useAlbumEditor';
import { useRef, useState } from 'react';
import { Navigation } from '../useCollectionNavigation';
import { PeoplePanel } from '../people/PeoplePanel';
import { AlbumSummary, AlbumSummaryPage, Collection } from '../../../api';
import { ActiveDialog } from '../dialogs';
import { useAlbums } from './useAlbums';
import { desktopAlbumsPerPage } from '../useBrowseCache';
import { MobileAlbumSlider } from './MobileAlbumSlider';
import { AlbumCard } from './AlbumCard';

export function AlbumBrowser({
  editor,
  selected,
  navigation,
  total,
  albumData,
  mobileAlbumItems,
  albumSummaryPage,
  setActiveDialog,
}: {
  editor: AlbumEditor;
  selected: Collection;
  navigation: Navigation;
  total: number;
  albumData: ReturnType<typeof useAlbums>;
  mobileAlbumItems: AlbumSummary[];
  albumSummaryPage: AlbumSummaryPage;
  setActiveDialog: (dialog: ActiveDialog) => void;
}) {
  const {
    isMobile,
    mobileAlbumHasMore,
    loadingMobileAlbums,
    mobileAlbumLoadError,
    loadMobileAlbumChunk,
  } = albumData;
  const { people, memoryView, setMemoryView, selectedAlbumId, selectAlbum } = navigation;
  const [showPeople, setShowPeople] = useState(false);
  const peopleButton = useRef<HTMLButtonElement>(null);
  const available = !!people.api && !people.denied;
  const viewingPeople = available && showPeople && memoryView === 'ALL';
  if (showPeople && !viewingPeople) setShowPeople(false);
  const selectedCollectionId = selected.id;

  const albumsPerPage = desktopAlbumsPerPage;
  const albumPageCount = Math.max(1, Math.ceil(albumSummaryPage.totalItems / albumsPerPage));
  const visibleAlbums = albumSummaryPage.items;
  const allAlbumsSelected = selectedAlbumId === undefined;
  return (
    <section className="albums-section">
      <div className="album-heading">
        <h2>
          {available ? (
            <>
              <button
                type="button"
                aria-pressed={!viewingPeople}
                onClick={() => setShowPeople(false)}
              >
                Альбоми
              </button>
              <button
                type="button"
                aria-pressed={viewingPeople}
                ref={peopleButton}
                onClick={() => {
                  setMemoryView('ALL');
                  setShowPeople(true);
                }}
              >
                Знайомі
              </button>
            </>
          ) : (
            'Альбоми'
          )}
        </h2>
        {!viewingPeople && selected.canContribute && !selected.phone && (
          <button
            type="button"
            className="album-add-action"
            onClick={() => setActiveDialog('ALBUM')}
            aria-label="Створити альбом"
            title="Створити альбом"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M12 4v16M4 12h16" />
            </svg>
          </button>
        )}
        {!viewingPeople && (
          <AlbumActions navigation={navigation} pageCount={isMobile ? 1 : albumPageCount} />
        )}
      </div>
      <div hidden={viewingPeople}>
        {isMobile ? (
          <MobileAlbumSlider
            editor={editor}
            key={selectedCollectionId}
            albums={mobileAlbumItems}
            selectedAlbumId={selectedAlbumId}
            allSelected={allAlbumsSelected}
            hasMore={mobileAlbumHasMore}
            loadingMore={loadingMobileAlbums}
            loadError={mobileAlbumLoadError}
            onNearEnd={() => {
              if (selectedCollectionId) void loadMobileAlbumChunk(selectedCollectionId);
            }}
            onRetry={() => {
              if (selectedCollectionId) void loadMobileAlbumChunk(selectedCollectionId);
            }}
            onOpen={selectAlbum}
          />
        ) : (
          <div className="albums-grid">
            {visibleAlbums.map((album) => (
              <AlbumCard
                editor={editor}
                key={album.id}
                album={album}
                selected={album.id === selectedAlbumId}
                allSelected={allAlbumsSelected}
                onOpen={() => selectAlbum(album.id)}
              />
            ))}
          </div>
        )}
      </div>
      <PeoplePanel people={people} visible={viewingPeople} total={total} toggle={peopleButton} />
    </section>
  );
}

function AlbumActions({
  navigation,
  pageCount: albumPageCount,
}: {
  navigation: Navigation;
  pageCount: number;
}) {
  const { albumPage, setAlbumPage, showAllMemories, selectedAlbumId } = navigation;
  const allAlbumsSelected = selectedAlbumId === undefined;
  const albumsPerPage = desktopAlbumsPerPage;
  return (
    <div className="album-actions">
      <button
        type="button"
        className="all-albums-button"
        onClick={showAllMemories}
        aria-pressed={allAlbumsSelected}
      >
        Усі альбоми
      </button>
      {albumPageCount > 1 && (
        <div className="album-page-controls" aria-label="Гортання альбомів">
          <button
            type="button"
            onClick={() => setAlbumPage((current) => Math.max(0, current - 1))}
            disabled={albumPage === 0}
            aria-label={`Попередні ${albumsPerPage} альбомів`}
          >
            ‹
          </button>
          <span aria-live="polite">
            {albumPage + 1} / {albumPageCount}
          </span>
          <button
            type="button"
            onClick={() => setAlbumPage((current) => Math.min(albumPageCount - 1, current + 1))}
            disabled={albumPage >= albumPageCount - 1}
            aria-label={`Наступні ${albumsPerPage} альбомів`}
          >
            ›
          </button>
        </div>
      )}
    </div>
  );
}
