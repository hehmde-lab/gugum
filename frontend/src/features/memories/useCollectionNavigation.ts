import { useState, useEffect, useCallback, useRef } from 'react';
import { api, Collection, Session, User } from '../../api';
import { MemoryView, MediaTypeFilter, SavedNavigation } from '../../shared/navigation';
import { usePeople } from './people/usePeople';
import { BrowseCache, desktopAlbumsPerPage } from './useBrowseCache';
export function useCollectionNavigation(
  session: Session,
  initialNavigation: SavedNavigation | undefined,
  onNavigationChange: (next: SavedNavigation) => void,
  cache: BrowseCache,
) {
  const { albumSummaryPage, handleRequestError } = cache;
  const [loadingCollections, setLoading] = useState(true);

  const [collections, setCollections] = useState<Collection[]>([]);
  const [selectedCollectionId, setSelectedCollectionId] = useState<number | undefined>(
    initialNavigation?.collectionId,
  );
  const [selectedAlbumId, setSelectedAlbumId] = useState<number | undefined>(
    initialNavigation?.albumId,
  );
  const [albumPage, setAlbumPage] = useState(initialNavigation?.albumPage ?? 0);
  const [memoryView, setMemoryView] = useState<MemoryView>(
    initialNavigation?.memoryView ?? 'LATEST',
  );
  const [mediaTypeFilter, setMediaTypeFilter] = useState<MediaTypeFilter>(
    initialNavigation?.mediaTypeFilter ?? 'ALL',
  );
  const [users, setUsers] = useState<User[]>([]);
  const previousCollectionId = useRef(selectedCollectionId);
  const selected = collections.find((collection) => collection.id === selectedCollectionId);
  const people = usePeople(session.accessToken, selected, selectedAlbumId, cache);
  const albumPageCount = Math.max(1, Math.ceil(albumSummaryPage.totalItems / desktopAlbumsPerPage));
  const selectAlbum = (albumId: number) => {
    setSelectedAlbumId(albumId);
    setMemoryView('ALL');
  };
  const showAllMemories = () => {
    setSelectedAlbumId(undefined);
    setMemoryView('ALL');
  };
  const loadCollections = useCallback(async () => {
    const next = await api.listCollections(session.accessToken);
    setCollections(next);
    setSelectedCollectionId((current) =>
      next.some((collection) => collection.id === current) ? current : next[0]?.id,
    );
  }, [session.accessToken]);
  useEffect(() => {
    void (async () => {
      try {
        await Promise.all([loadCollections(), api.listUsers(session.accessToken).then(setUsers)]);
      } catch (reason) {
        handleRequestError(reason, 'Не вдалося завантажити колекції.');
      } finally {
        setLoading(false);
      }
    })();
  }, [handleRequestError, loadCollections, session.accessToken, setLoading]);

  useEffect(() => {
    if (previousCollectionId.current === selectedCollectionId) return;
    previousCollectionId.current = selectedCollectionId;
    setSelectedAlbumId(undefined);
    setAlbumPage(0);
    setMemoryView('LATEST');
  }, [selectedCollectionId]);
  useEffect(() => {
    onNavigationChange({
      email: session.email,
      collectionId: selectedCollectionId,
      albumId: selectedAlbumId,
      memoryView,
      mediaTypeFilter,
      albumPage,
    });
  }, [
    albumPage,
    mediaTypeFilter,
    memoryView,
    onNavigationChange,
    selectedAlbumId,
    selectedCollectionId,
    session.email,
  ]);
  useEffect(() => {
    // Wait for the restored page before clamping to the available album count.
    if (albumSummaryPage.page === albumPage && albumPage >= albumPageCount)
      setAlbumPage(albumPageCount - 1);
  }, [albumPage, albumPageCount, albumSummaryPage.page]);
  return {
    collections,
    selected,
    loadCollections,
    users,
    loadingCollections,
    selectedCollectionId,
    setSelectedCollectionId,
    selectedAlbumId,
    setSelectedAlbumId,
    selectAlbum,
    showAllMemories,
    albumPage,
    setAlbumPage,
    memoryView,
    setMemoryView: (next: MemoryView) => {
      if (next === 'LATEST') people.clear();
      setMemoryView(next);
    },
    people,
    mediaTypeFilter: people.active ? ('IMAGE' as const) : mediaTypeFilter,
    setMediaTypeFilter: (next: MediaTypeFilter) => {
      if (next !== 'IMAGE') people.clear();
      setMediaTypeFilter(next);
    },
  };
}
export type Navigation = ReturnType<typeof useCollectionNavigation>;
