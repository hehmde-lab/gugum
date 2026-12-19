import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { editAlbum } from './albumApi';
import { Session, ApiError, AlbumSummary, Asset, Memory } from '../../../api';
import { BrowseCache, isAccessFailure } from '../useBrowseCache';
import { Navigation } from '../useCollectionNavigation';
import { useAlbums } from './useAlbums';

type Mode = 'rename' | 'delete' | 'cover';
type Change = { name: string } | { memory: Memory; asset: Asset } | 'delete';

function changedAlbum(album: AlbumSummary, change: Exclude<Change, 'delete'>): AlbumSummary {
  if ('name' in change) return { ...album, name: change.name };
  const { memory, asset } = change;
  const cover = {
    memoryId: memory.id,
    assetId: asset.id,
    contentType: asset.contentType,
    viewUrl: asset.previewUrl,
    expiresAt: asset.previewUrlExpiresAt,
  };
  return {
    ...album,
    previews: [cover, ...album.previews.filter((item) => item.assetId !== asset.id)].slice(0, 3),
  };
}

export function useAlbumEditor(
  session: Session,
  navigation: Navigation,
  data: ReturnType<typeof useAlbums>,
  cache: BrowseCache,
  clearSelection: () => void,
  clearAlbumPositions: () => void,
) {
  const { selected, selectedAlbumId: id, albumPage } = navigation;
  const { albumSummaryPage, mobileAlbumItems, accessRevision, handleRequestError } = cache;
  const { albums, loadAlbums } = data;
  const album =
    (data.isMobile ? mobileAlbumItems : albumSummaryPage.items).find((a) => a.id === id) ??
    albums.find((a) => a.id === id);
  const collectionId = selected?.id;
  const editable = selected?.canContribute && id && album && !album.noAlbum ? album : undefined;
  const [mode, setMode] = useState<Mode>();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string>();
  const pending = useRef<AbortController>();

  useLayoutEffect(() => {
    setMode(undefined);
    setFailure(undefined);
    setSaving(false);
    return () => pending.current?.abort();
  }, [collectionId, id, selected?.canContribute, accessRevision]);

  // A restored selection or a change of page can put the open album outside the visible cards.
  useEffect(() => {
    if (!collectionId || !id || album || !albumSummaryPage.items.length) return;
    const controller = new AbortController();
    void loadAlbums(collectionId, controller.signal).catch((reason) => {
      if (!controller.signal.aborted) handleRequestError(reason, 'Не вдалося завантажити альбоми.');
    });
    return () => controller.abort();
  }, [id, album, collectionId, albumSummaryPage.items.length, handleRequestError, loadAlbums]);

  function open(next: Mode) {
    if (!editable) return;
    setMode(next);
    setFailure(undefined);
    if (next === 'cover') {
      clearSelection();
      navigation.setMediaTypeFilter('ALL');
      navigation.setRange(undefined);
      navigation.setMemoryView('ALL');
    }
  }
  function close() {
    if (!saving) setMode(undefined);
  }
  async function save(change: Change) {
    if (!editable || !collectionId || saving) return;
    const controller = new AbortController();
    pending.current = controller;
    setSaving(true);
    setFailure(undefined);
    try {
      await editAlbum(
        session.accessToken,
        collectionId,
        editable.id,
        change === 'delete' || 'name' in change ? change : { coverAssetId: change.asset.id },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      cache.desktopAlbumSummaryCache.current.clear();
      cache.desktopAlbumSummaryRequests.current.clear();
      cache.albumSummaryRequestController.current?.abort();
      if (change === 'delete') {
        clearSelection();
        clearAlbumPositions();
        data.updateAlbumName(editable.id);
        cache.feedCache.current.clear();
        cache.setLatestMemories([]);
        cache.setPreviewItems([]);
        navigation.showAllMemories();
        cache.setAlbumSummaryPage((page) => ({
          ...page,
          items: page.items.filter((a) => a.id !== editable.id),
        }));
      } else {
        if ('name' in change) data.updateAlbumName(editable.id, change.name);
        const update = (items: AlbumSummary[]) =>
          items.map((a) => (a.id === editable.id ? changedAlbum(a, change) : a));
        cache.setAlbumSummaryPage((page) => ({ ...page, items: update(page.items) }));
        cache.setMobileAlbumItems(update);
      }
      // A rename can reorder equally sized albums across page boundaries.
      if (change === 'delete' || 'name' in change)
        void data.loadAlbumSummaries(collectionId, albumPage, true);
      setMode(undefined);
    } catch (reason) {
      if (controller.signal.aborted) return;
      const message =
        reason instanceof ApiError
          ? reason.message
          : 'Не вдалося зберегти зміни. Спробуйте ще раз.';
      if (isAccessFailure(reason)) handleRequestError(reason, message);
      else setFailure(message);
    } finally {
      if (!controller.signal.aborted) setSaving(false);
    }
  }
  return { album, editable, mode, saving, failure, open, close, save };
}
export type AlbumEditor = ReturnType<typeof useAlbumEditor>;
