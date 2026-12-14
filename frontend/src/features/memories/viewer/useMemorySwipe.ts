import { useRef, useState } from 'react';
import { Asset, Memory } from '../../../api';
import { previewAsset } from '../previews';

export function useMemorySwipe(
  touchPoints: React.MutableRefObject<Map<number, { x: number; y: number }>>,
  imageZoom: number,
  previousMemory: Memory | undefined,
  nextMemory: Memory | undefined,
  memory: Memory,
  onSelectMemory: (memory: Memory, asset?: Asset) => void,
  onRequestNextMemory?: (memory: Memory) => void,
) {
  const memorySwipe = useRef<{ pointerId: number; x: number; y: number }>();
  const [swipeOffset, setSwipeOffset] = useState(0);
  const startMemorySwipe = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'touch' || window.matchMedia('(max-width: 700px)').matches === false)
      return;
    if (touchPoints.current.size !== 1 || imageZoom !== 1) {
      memorySwipe.current = undefined;
      setSwipeOffset(0);
      return;
    }
    memorySwipe.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const moveMemorySwipe = (event: React.PointerEvent<HTMLDivElement>) => {
    const swipe = memorySwipe.current;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    if (touchPoints.current.size !== 1 || imageZoom !== 1) {
      memorySwipe.current = undefined;
      setSwipeOffset(0);
      return;
    }
    const horizontalDistance = event.clientX - swipe.x;
    if (Math.abs(horizontalDistance) <= Math.abs(event.clientY - swipe.y)) return;
    setSwipeOffset(Math.max(-88, Math.min(88, horizontalDistance)));
  };
  const endMemorySwipe = (event: React.PointerEvent<HTMLDivElement>) => {
    const swipe = memorySwipe.current;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    memorySwipe.current = undefined;
    const horizontalDistance = event.clientX - swipe.x;
    const threshold = Math.min(96, event.currentTarget.clientWidth * 0.18);
    const isHorizontalSwipe =
      Math.abs(horizontalDistance) >= threshold &&
      Math.abs(horizontalDistance) > Math.abs(event.clientY - swipe.y);
    setSwipeOffset(0);
    if (!isHorizontalSwipe || imageZoom !== 1) return;
    if (horizontalDistance > 0 && previousMemory)
      onSelectMemory(previousMemory, previewAsset(previousMemory));
    if (horizontalDistance < 0) {
      if (nextMemory) onSelectMemory(nextMemory, previewAsset(nextMemory));
      else onRequestNextMemory?.(memory);
    }
  };
  const activeMediaClassName =
    swipeOffset === 0 ? 'memory-viewer-active-media' : 'memory-viewer-active-media is-swiping';
  const activeMediaStyle = { '--viewer-swipe-offset': `${swipeOffset}px` } as React.CSSProperties;
  return {
    activeMediaClassName,
    activeMediaStyle,
    swipeHandlers: {
      onPointerDown: startMemorySwipe,
      onPointerMove: moveMemorySwipe,
      onPointerUp: endMemorySwipe,
      onPointerCancel() {
        memorySwipe.current = undefined;
        setSwipeOffset(0);
      },
    },
  };
}
