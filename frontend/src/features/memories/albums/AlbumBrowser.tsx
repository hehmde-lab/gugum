import { AlbumSummary, AlbumSummaryPage, Collection } from '../../../api';
import { ActiveDialog } from '../dialogs';
import { useAlbums } from './useAlbums';
import { desktopAlbumsPerPage } from '../useBrowseCache';
import { MobileAlbumSlider } from './MobileAlbumSlider';
import { AlbumCard } from './AlbumCard';
import { AlbumMembershipIcon } from '../icons';

export function AlbumBrowser({
  selected,
  albumData,
  mobileAlbumItems,
  selectedAlbumId,
  albumSummaryPage,
  albumPage,
  setAlbumPage,
  showAllMemories,
  selectAlbum,
  setActiveDialog,
}: {
  selected: Collection;
  albumData: ReturnType<typeof useAlbums>;
  mobileAlbumItems: AlbumSummary[];
  selectedAlbumId?: number;
  albumSummaryPage: AlbumSummaryPage;
  albumPage: number;
  setAlbumPage: React.Dispatch<React.SetStateAction<number>>;
  showAllMemories: () => void;
  selectAlbum: (id: number) => void;
  setActiveDialog: (dialog: ActiveDialog) => void;
}) {
  const {
    isMobile,
    mobileAlbumHasMore,
    loadingMobileAlbums,
    mobileAlbumLoadError,
    loadMobileAlbumChunk,
  } = albumData;
  const selectedCollectionId = selected.id;

  const albumsPerPage = desktopAlbumsPerPage;
  const albumPageCount = Math.max(1, Math.ceil(albumSummaryPage.totalItems / albumsPerPage));
  const visibleAlbums = albumSummaryPage.items;
  const allAlbumsSelected = selectedAlbumId === undefined;
  return (
    <section className="albums-section">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Альбоми</p>
        </div>
        <div className="album-actions">
          <button
            type="button"
            className={
              allAlbumsSelected
                ? 'secondary all-albums-button active'
                : 'secondary all-albums-button'
            }
            onClick={showAllMemories}
            aria-pressed={allAlbumsSelected}
          >
            Усі альбоми
          </button>
          {selected.canContribute && (
            <button
              type="button"
              className="album-add-action"
              onClick={() => setActiveDialog('ALBUM')}
              aria-label="Створити альбом"
              title="Створити альбом"
            >
              <AlbumMembershipIcon />
            </button>
          )}
          {!isMobile && (
            <div className="album-page-controls" aria-label="Гортання альбомів">
              <button
                type="button"
                className="secondary icon-button"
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
                className="secondary icon-button"
                onClick={() => setAlbumPage((current) => Math.min(albumPageCount - 1, current + 1))}
                disabled={albumPage >= albumPageCount - 1}
                aria-label={`Наступні ${albumsPerPage} альбомів`}
              >
                ›
              </button>
            </div>
          )}
        </div>
      </div>
      {isMobile ? (
        <MobileAlbumSlider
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
              key={album.id}
              album={album}
              selected={album.id === selectedAlbumId}
              allSelected={allAlbumsSelected}
              onOpen={() => selectAlbum(album.id)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
