import { useState, useEffect, useCallback, useRef } from 'react';
import { api, Collection, DateRange, Session, User } from '../../api';
import { MemoryView, MediaTypeFilter, SavedNavigation } from '../../shared/navigation';
import { usePeople } from './people/usePeople';
import { useDateBounds } from './feed/useDateBounds';
import { BrowseCache, desktopAlbumsPerPage, isAccessFailure } from './useBrowseCache';

function localizeFamilyCollection(collection: Collection) {
  if (!collection.global) return collection;
  return {
    ...collection,
    name: collection.name === 'Family memories' ? 'Сімейні спогади' : collection.name,
    description:
      collection.description === 'Default collection shared by the family.'
        ? 'Спільна колекція для всієї сім’ї'
        : collection.description,
  };
}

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
  const [range, setRange] = useState<DateRange>();
  const [usersStale, setUsersStale] = useState(false);
  const userRequest = useRef<symbol>();
  const loadUsers = useCallback(async () => {
    const request = Symbol();
    userRequest.current = request;
    try {
      const next = await api.listUsers(session.accessToken);
      if (request !== userRequest.current) return;
      setUsers(next);
      setUsersStale(false);
    } catch (reason) {
      if (request !== userRequest.current) return;
      setUsersStale(true);
      if (isAccessFailure(reason)) {
        setUsers([]);
        handleRequestError(reason, 'Не вдалося завантажити користувачів.');
      }
    }
  }, [session.accessToken, handleRequestError]);
  useEffect(() => {
    void loadUsers();
    return () => {
      userRequest.current = undefined;
    };
  }, [loadUsers]);
  const previousCollectionId = useRef(selectedCollectionId);
  const selected = collections.find((collection) => collection.id === selectedCollectionId);
  const people = usePeople(session.accessToken, selected, selectedAlbumId, cache);
  const calendar = useDateBounds(session, selected?.id, cache);
  const albumPageCount = Math.max(1, Math.ceil(albumSummaryPage.totalItems / desktopAlbumsPerPage));
  const selectAlbum = (albumId: number) => {
    setSelectedAlbumId(albumId);
    setMemoryView('ALL');
  };
  const showAllMemories = () => {
    setSelectedAlbumId(undefined);
    setMemoryView('ALL');
  };
  const collectionRequest = useRef(0);
  const loadCollections = useCallback(async () => {
    const request = ++collectionRequest.current;
    const next = await api.listCollections(session.accessToken);
    if (request !== collectionRequest.current) return;
    setCollections(next.map(localizeFamilyCollection));
    setSelectedCollectionId((current) =>
      next.some((collection) => collection.id === current) ? current : next[0]?.id,
    );
  }, [session.accessToken]);
  useEffect(() => {
    void (async () => {
      try {
        await loadCollections();
      } catch (reason) {
        handleRequestError(reason, 'Не вдалося завантажити колекції.');
      } finally {
        setLoading(false);
      }
    })();
  }, [handleRequestError, loadCollections, setLoading]);

  useEffect(() => {
    if (previousCollectionId.current === selectedCollectionId) return;
    previousCollectionId.current = selectedCollectionId;
    setSelectedAlbumId(undefined);
    setMediaTypeFilter('ALL');
    setRange(undefined);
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
    usersStale,
    loadUsers,
    loadingCollections,
    selectedCollectionId,
    setSelectedCollectionId,
    selectedAlbumId,
    showSavedMemories: (albumId: number) => {
      people.clear();
      setRange(undefined);
      setMediaTypeFilter('ALL');
      setSelectedAlbumId((current) => (current === undefined ? undefined : albumId));
    },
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
    calendar,
    range,
    setRange,
    mediaTypeFilter: people.active ? ('IMAGE' as const) : mediaTypeFilter,
    setMediaTypeFilter: (next: MediaTypeFilter) => {
      if (next !== 'IMAGE') people.clear();
      setMediaTypeFilter(next);
    },
  };
}
export type Navigation = ReturnType<typeof useCollectionNavigation>;
