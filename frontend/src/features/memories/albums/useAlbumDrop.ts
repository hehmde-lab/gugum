import { useCallback, useEffect, useRef, useState } from 'react';
import { Album, Memory } from '../../../api';
import { ActiveDialog } from '../dialogs';

export type MemoryTouchDrag = { memory: Memory; x: number; y: number };

export function useAlbumDrop(dropAlbums: Album[], setActiveDialog: (value: ActiveDialog) => void) {
  const [albumMembershipChange, setAlbumMembershipChange] = useState<{
    memory: Memory;
    target: Album;
    mode: 'FROM_NO_ALBUM' | 'TO_NO_ALBUM' | 'CHOICE' | 'ALREADY_THERE';
  }>();
  const draggedMemoryRef = useRef<Memory>();
  const [dragPreview, setDragPreview] = useState<{ memory: Memory; x: number; y: number }>();
  const requestAlbumDrop = useCallback(
    (target: Album) => {
      const memory = draggedMemoryRef.current;
      if (!memory) return;
      const mode = memory.albumIds.includes(target.id)
        ? 'ALREADY_THERE'
        : memory.albumIds.includes(0)
          ? 'FROM_NO_ALBUM'
          : target.noAlbum
            ? 'TO_NO_ALBUM'
            : 'CHOICE';
      setAlbumMembershipChange({ memory, target, mode });
      draggedMemoryRef.current = undefined;
      setActiveDialog('ALBUM_MEMBERSHIP');
    },
    [setActiveDialog],
  );
  useEffect(() => {
    const rememberDraggedMemory = (event: Event) => {
      draggedMemoryRef.current = (event as CustomEvent<Memory>).detail;
    };
    const showDragPreview = (event: Event) =>
      setDragPreview((event as CustomEvent<{ memory: Memory; x: number; y: number }>).detail);
    const moveDragPreview = (event: DragEvent) =>
      setDragPreview((current) => current && { ...current, x: event.clientX, y: event.clientY });
    let touchAlbumCard: HTMLElement | undefined;
    const clearTouchAlbum = () => {
      touchAlbumCard?.classList.remove('touch-receiving-drop');
      touchAlbumCard = undefined;
    };
    const albumAt = (x: number, y: number) => {
      const card = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-album-id]');
      const album =
        card && dropAlbums.find((candidate) => candidate.id === Number(card.dataset.albumId));
      const nextTouchAlbumCard = album && card ? card : undefined;
      if (nextTouchAlbumCard !== touchAlbumCard) {
        clearTouchAlbum();
        touchAlbumCard = nextTouchAlbumCard;
        touchAlbumCard?.classList.add('touch-receiving-drop');
      }
      return album;
    };
    let activeTouchDrag: MemoryTouchDrag | undefined;
    let autoScrollFrame: number | undefined;
    const stopTouchAutoScroll = () => {
      activeTouchDrag = undefined;
      if (autoScrollFrame !== undefined) window.cancelAnimationFrame(autoScrollFrame);
      autoScrollFrame = undefined;
    };
    const autoScrollTouchDrag = () => {
      autoScrollFrame = undefined;
      if (!activeTouchDrag) return;
      const edge = 88;
      const topDistance = activeTouchDrag.y;
      const bottomDistance = window.innerHeight - activeTouchDrag.y;
      const amount =
        topDistance < edge
          ? -Math.ceil((edge - topDistance) / 8)
          : bottomDistance < edge
            ? Math.ceil((edge - bottomDistance) / 8)
            : 0;
      if (!amount) return;
      window.scrollBy({ top: amount, behavior: 'auto' });
      albumAt(activeTouchDrag.x, activeTouchDrag.y);
      autoScrollFrame = window.requestAnimationFrame(autoScrollTouchDrag);
    };
    const startTouchAutoScroll = () => {
      if (autoScrollFrame === undefined)
        autoScrollFrame = window.requestAnimationFrame(autoScrollTouchDrag);
    };
    const hideDragPreview = () => {
      setDragPreview(undefined);
      clearTouchAlbum();
    };
    const cancelDrag = () => {
      draggedMemoryRef.current = undefined;
      stopTouchAutoScroll();
      hideDragPreview();
    };
    const moveTouchDragPreview = (event: Event) => {
      const detail = (event as CustomEvent<MemoryTouchDrag>).detail;
      activeTouchDrag = detail;
      setDragPreview(detail);
      albumAt(detail.x, detail.y);
      startTouchAutoScroll();
    };
    const endTouchDrag = (event: Event) => {
      const detail = (event as CustomEvent<MemoryTouchDrag>).detail;
      stopTouchAutoScroll();
      const album = albumAt(detail.x, detail.y);
      hideDragPreview();
      if (album) requestAlbumDrop(album);
    };
    const dropIntoAlbum = (event: Event) => {
      hideDragPreview();
      requestAlbumDrop((event as CustomEvent<Album>).detail);
    };
    window.addEventListener('gugum-memory-drag', rememberDraggedMemory);
    window.addEventListener('gugum-memory-drag-preview', showDragPreview);
    window.addEventListener('dragover', moveDragPreview);
    window.addEventListener('gugum-memory-drag-end', cancelDrag);
    window.addEventListener('gugum-memory-touch-drag-start', moveTouchDragPreview);
    window.addEventListener('gugum-memory-touch-drag-move', moveTouchDragPreview);
    window.addEventListener('gugum-memory-touch-drag-end', endTouchDrag);
    window.addEventListener('gugum-album-drop', dropIntoAlbum);
    return () => {
      stopTouchAutoScroll();
      clearTouchAlbum();
      window.removeEventListener('gugum-memory-drag', rememberDraggedMemory);
      window.removeEventListener('gugum-memory-drag-preview', showDragPreview);
      window.removeEventListener('dragover', moveDragPreview);
      window.removeEventListener('gugum-memory-drag-end', cancelDrag);
      window.removeEventListener('gugum-memory-touch-drag-start', moveTouchDragPreview);
      window.removeEventListener('gugum-memory-touch-drag-move', moveTouchDragPreview);
      window.removeEventListener('gugum-memory-touch-drag-end', endTouchDrag);
      window.removeEventListener('gugum-album-drop', dropIntoAlbum);
    };
  }, [dropAlbums, requestAlbumDrop]);
  return { albumMembershipChange, setAlbumMembershipChange, dragPreview };
}
