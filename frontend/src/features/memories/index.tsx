import { AccountNames, useAccountNames } from '../../shared/accountNames';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Memory, Session } from '../../api';
import { SavedNavigation } from '../../shared/navigation';
import { useSelection } from './feed/useSelection';
import { MemoryFeed } from './feed/MemoryFeed';
import { CollectionLayout } from './CollectionLayout';
import { useCollectionNavigation } from './useCollectionNavigation';
import { FocusedMemory } from './viewer/FocusedMemory';

import { AlbumEditDialog } from './albums/AlbumEditor';
import { useAlbumEditor } from './albums/useAlbumEditor';
import { AlbumBrowser } from './albums/AlbumBrowser';
import { MembershipDialogs } from './albums/MembershipDialogs';
import { DeleteDialogs } from './DeleteDialogs';
import { TrashDialogs } from './trash/TrashDialogs';
import { UploadDialog } from './UploadDialog';
import { CreateDialogs } from './CreateDialogs';
import { AccessDialogs } from './AccessDialogs';
import { useCollectionDialog } from './dialogs';
import { useAlbums } from './albums/useAlbums';
import { useMemoryFeed } from './feed/useMemoryFeed';
import { useBrowseCache } from './useBrowseCache';
import { useFocusedMemory } from './viewer/useFocusedMemory';
export function Workspace({
  session,
  platform,
  initialNavigation,
  onLogout,
  onUnauthorized,
  onNavigationChange,
}: {
  session: Session;
  platform: boolean;
  initialNavigation?: SavedNavigation;
  onLogout: () => void;
  onUnauthorized: () => void;
  onNavigationChange: (navigation: SavedNavigation) => void;
}) {
  const [memoryToDelete, setMemoryToDelete] = useState<Memory>();
  const [memoryAlbumChoice, setMemoryAlbumChoice] = useState<number | 'NEW'>(0);
  const [saving, setSaving] = useState(false);
  const cache = useBrowseCache(onUnauthorized);

  const navigation = useCollectionNavigation(session, initialNavigation, onNavigationChange, cache);
  const {
    selected,
    people,
    selectedCollectionId,
    selectedAlbumId,
    albumPage,
    mediaTypeFilter,
    users,
    loadCollections,
    setSelectedCollectionId,
    showSavedMemories,
  } = navigation;
  const { scope, activeDialog, setActiveDialog } = useCollectionDialog(selected);
  const pendingUpload = useRef<AbortController>();
  useLayoutEffect(() => () => pendingUpload.current?.abort(), [scope, activeDialog]);
  const { error, setError, handleRequestError, clearCaches, previewItems, albumSummaryPage } =
    cache;
  const feed = useMemoryFeed(cache, session, navigation);
  const { loadMemories, removeMemoriesFromFeeds } = feed;

  const albumData = useAlbums(cache, session, selectedCollectionId, albumPage);
  const { albums, loadAlbums, loadAlbumSummaries, adjustAlbumCounts } = albumData;
  const viewer = useFocusedMemory(
    session,
    selected,
    selectedAlbumId,
    mediaTypeFilter,
    cache,
    people.active?.id,
    navigation.range,
  );
  function replaceMemoryInFeeds(updated: Memory) {
    feed.replaceMemoryInFeeds(updated);
    viewer.updateViewedMemory(updated);
  }
  const closeDialog = () => {
    setActiveDialog(undefined);
    setMemoryToDelete(undefined);
    setError(undefined);
  };
  const dialogProps = {
    activeDialog,
    setActiveDialog,
    closeDialog,
    saving,
    setSaving,
    error,
    setError,
    handleRequestError,
    selected,
    session,
  };

  const selection = useSelection(navigation, cache, albumData, dialogProps);
  const {
    selectedMemoryIds,
    setSelectedMemoryIds,
    bulkAlbumTargetId,
    setBulkAlbumTargetId,
    bulkAlbumOperation,
    setBulkAlbumOperation,
  } = selection;

  const editor = useAlbumEditor(
    session,
    navigation,
    albumData,
    cache,
    selection.clearSelection,
    viewer.clearAlbumPositions,
  );

  const allMemories = Array.from(
    new Map(previewItems.map((item) => [item.memory.id, item.memory])).values(),
  );
  const { refresh: refreshPeople } = people;
  const { refresh: refreshDates } = navigation.calendar;
  const revalidateVisibleData = useCallback(
    (collectionId: number) => {
      refreshPeople();
      refreshDates();
      void loadMemories(collectionId, true);
      void loadAlbumSummaries(collectionId, albumPage, true);
    },
    [albumPage, loadAlbumSummaries, loadMemories, refreshPeople, refreshDates],
  );

  function refreshWorkspace() {
    if (!selected) return;
    void navigation.loadUsers();
    void loadCollections().catch((reason) =>
      handleRequestError(reason, 'Не вдалося оновити колекції.'),
    );
    revalidateVisibleData(selected.id);
  }

  function requestMemoryDeletion(memory: Memory) {
    setMemoryToDelete(memory);
    setActiveDialog(
      selectedAlbumId !== undefined &&
        selectedAlbumId !== 0 &&
        memory.albumIds.filter((albumId) => albumId !== 0).length > 1
        ? 'DELETE_MEMORY_FROM_ALBUM'
        : 'DELETE_MEMORY',
    );
  }

  async function openUpload() {
    if (!selected?.canContribute) return;
    pendingUpload.current?.abort();
    const request = new AbortController();
    pendingUpload.current = request;
    try {
      await loadAlbums(selected.id, request.signal);
      if (request.signal.aborted) return;
      setMemoryAlbumChoice(selectedAlbumId ?? 0);
      setActiveDialog('MEMORY');
    } catch (reason) {
      if (!request.signal.aborted) handleRequestError(reason, 'Не вдалося завантажити альбоми.');
    }
  }
  const albumChanges = {
    selectedMemoryIds,
    allMemories,
    adjustAlbumCounts,
    loadAlbumSummaries,
    albumPage,
    loadMemories,
    replaceMemoryInFeeds,
  };

  const names = useAccountNames(users, session);
  return (
    <AccountNames.Provider value={names}>
      <CollectionLayout
        session={session}
        platform={platform}
        onLogout={onLogout}
        onRefresh={refreshWorkspace}
        navigation={navigation}
        setActiveDialog={setActiveDialog}
        error={error}
      >
        {selected && (
          <>
            <div hidden={editor.mode === 'cover'}>
              <AlbumBrowser
                editor={editor}
                key={selected.id + ':' + cache.accessRevision}
                navigation={navigation}
                total={feed.previewTotalItems}
                selected={selected}
                albumData={albumData}
                mobileAlbumItems={cache.mobileAlbumItems}
                albumSummaryPage={albumSummaryPage}
                setActiveDialog={setActiveDialog}
              />
            </div>
            <MemoryFeed
              editor={editor}
              selected={selected}
              onUpload={openUpload}
              onOpenTrash={() => setActiveDialog('DELETED_MEMORIES')}
              navigation={navigation}
              cache={cache}
              feed={feed}
              albumData={albumData}
              selection={selection}
              onRefresh={refreshWorkspace}
              openMemoryViewer={viewer.openMemoryViewer}
              requestMemoryDeletion={requestMemoryDeletion}
            />
          </>
        )}
      </CollectionLayout>
      <AlbumEditDialog editor={editor} />
      <MembershipDialogs
        key={`membership-${scope}`}
        {...dialogProps}
        {...albumChanges}
        albums={albums}
        dropAlbums={albumData.isMobile ? cache.mobileAlbumItems : albumSummaryPage.items}
        bulkAlbumTargetId={bulkAlbumTargetId}
        setBulkAlbumTargetId={setBulkAlbumTargetId}
        bulkAlbumOperation={bulkAlbumOperation}
        setBulkAlbumOperation={setBulkAlbumOperation}
      />
      {activeDialog === 'DELETED_MEMORIES' && selected?.canContribute && (
        <TrashDialogs
          key={`trash-${scope}`}
          {...dialogProps}
          collectionId={selected.id}
          revalidateVisibleData={(id) => {
            cache.feedCache.current.clear();
            viewer.clearAlbumPositions();
            revalidateVisibleData(id);
          }}
          adjustAlbumCounts={adjustAlbumCounts}
        />
      )}
      <FocusedMemory
        viewer={viewer}
        people={people}
        selectedAlbumId={selectedAlbumId}
        albums={albums}
        memoryView={navigation.memoryView}
        allMemories={allMemories}
        cache={cache}
        feed={feed}
        selection={selection}
        dialogProps={dialogProps}
        revalidateVisibleData={revalidateVisibleData}
        replaceMemoryInFeeds={replaceMemoryInFeeds}
        requestMemoryDeletion={requestMemoryDeletion}
      />
      <CreateDialogs
        key={`create-${scope}`}
        {...dialogProps}
        loadCollections={loadCollections}
        setSelectedCollectionId={setSelectedCollectionId}
        clearAlbumCache={() => cache.desktopAlbumSummaryCache.current.clear()}
        loadAlbums={loadAlbums}
        loadAlbumSummaries={loadAlbumSummaries}
        albumPage={albumPage}
      />
      <UploadDialog
        key={`upload-${scope}`}
        {...dialogProps}
        albums={albums}
        loadAlbums={loadAlbums}
        revalidateVisibleData={revalidateVisibleData}
        loadMemories={loadMemories}
        showSavedMemories={showSavedMemories}
        memoryAlbumChoice={memoryAlbumChoice}
        setMemoryAlbumChoice={setMemoryAlbumChoice}
      />
      <AccessDialogs
        key={`access-${scope}`}
        {...dialogProps}
        users={users}
        usersStale={navigation.usersStale}
        loadUsers={navigation.loadUsers}
        platform={platform}
        loadCollections={loadCollections}
        clearCaches={clearCaches}
      />
      <DeleteDialogs
        key={`delete-${scope}`}
        {...dialogProps}
        {...albumChanges}
        setSelectedMemoryIds={setSelectedMemoryIds}
        memoryToDelete={memoryToDelete}
        setMemoryToDelete={setMemoryToDelete}
        closeViewer={viewer.closeViewer}
        selectedAlbumId={selectedAlbumId}
        onTrashed={(ids, resetPagination) => {
          removeMemoriesFromFeeds(ids, resetPagination);
          refreshPeople();
          refreshDates();
        }}
      />
    </AccountNames.Provider>
  );
}
