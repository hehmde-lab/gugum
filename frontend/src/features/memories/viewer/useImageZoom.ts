import { useEffect, useRef, useState } from 'react';
import { Asset } from '../../../api';

export function useImageZoom(
  activeAsset: Asset | undefined,
  immersiveView: boolean,
  selectedAssetId?: string,
) {
  const [imageZoom, setImageZoom] = useState(1);
  const [zoomOrigin, setZoomOrigin] = useState({ x: 50, y: 50 });
  const [imagePan, setImagePan] = useState({ x: 0, y: 0 });
  const activeMedia = useRef<HTMLDivElement>(null);
  const fullImage = useRef<HTMLImageElement>(null);
  const touchPoints = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number }>();
  const imageDrag = useRef<{
    pointerId: number;
    x: number;
    y: number;
    panX: number;
    panY: number;
  }>();
  useEffect(() => {
    setImageZoom(1);
    setZoomOrigin({ x: 50, y: 50 });
    setImagePan({ x: 0, y: 0 });
  }, [selectedAssetId]);
  useEffect(() => {
    if (immersiveView) {
      setImageZoom(1);
      setImagePan({ x: 0, y: 0 });
    }
  }, [immersiveView]);
  const constrainImagePan = (pan: { x: number; y: number }, zoom: number) => {
    const container = activeMedia.current;
    const image = fullImage.current;
    if (!container || !image?.naturalWidth || !image.naturalHeight) return pan;
    const scale = Math.min(
      container.clientWidth / image.naturalWidth,
      container.clientHeight / image.naturalHeight,
    );
    const width = image.naturalWidth * scale * zoom;
    const height = image.naturalHeight * scale * zoom;
    const maxX = Math.max(0, (width - container.clientWidth) / 2);
    const maxY = Math.max(0, (height - container.clientHeight) / 2);
    return { x: Math.min(maxX, Math.max(-maxX, pan.x)), y: Math.min(maxY, Math.max(-maxY, pan.y)) };
  };
  const setBoundedZoom = (zoom: number) => {
    const boundedZoom = Math.min(3, Math.max(1, zoom));
    setImageZoom(boundedZoom);
    setImagePan((current) =>
      boundedZoom === 1 ? { x: 0, y: 0 } : constrainImagePan(current, boundedZoom),
    );
  };
  const setZoomOriginAt = (element: HTMLDivElement, clientX: number, clientY: number) => {
    const bounds = element.getBoundingClientRect();
    setZoomOrigin({
      x: Math.min(100, Math.max(0, ((clientX - bounds.left) / bounds.width) * 100)),
      y: Math.min(100, Math.max(0, ((clientY - bounds.top) / bounds.height) * 100)),
    });
  };
  useEffect(() => {
    const element = activeMedia.current;
    if (!element || !activeAsset?.contentType.startsWith('image/')) return;
    const zoomWithWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setZoomOriginAt(element, event.clientX, event.clientY);
      setImageZoom((currentZoom) => {
        const nextZoom = Math.min(3, Math.max(1, currentZoom + (event.deltaY < 0 ? 0.15 : -0.15)));
        setImagePan((currentPan) =>
          nextZoom === 1 ? { x: 0, y: 0 } : constrainImagePan(currentPan, nextZoom),
        );
        return nextZoom;
      });
    };
    element.addEventListener('wheel', zoomWithWheel, { passive: false });
    return () => element.removeEventListener('wheel', zoomWithWheel);
  }, [activeAsset?.contentType, activeAsset?.id]);
  const pinchDistance = () => {
    const [first, second] = Array.from(touchPoints.current.values());
    return first && second ? Math.hypot(second.x - first.x, second.y - first.y) : undefined;
  };
  const startTouchZoom = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'touch') return;
    touchPoints.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture(event.pointerId);
    const distance = pinchDistance();
    if (distance) {
      pinch.current = { distance, zoom: imageZoom };
      imageDrag.current = undefined;
    }
  };
  const moveTouchZoom = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'touch' || !touchPoints.current.has(event.pointerId)) return;
    touchPoints.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const distance = pinchDistance();
    if (distance && pinch.current) {
      const [first, second] = Array.from(touchPoints.current.values());
      if (first && second)
        setZoomOriginAt(event.currentTarget, (first.x + second.x) / 2, (first.y + second.y) / 2);
      setBoundedZoom((pinch.current.zoom * distance) / pinch.current.distance);
    }
  };
  const endTouchZoom = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'touch') return;
    touchPoints.current.delete(event.pointerId);
    if (touchPoints.current.size < 2) pinch.current = undefined;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const startImageDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (imageZoom === 1 || (event.pointerType === 'touch' && touchPoints.current.size !== 1))
      return;
    imageDrag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      panX: imagePan.x,
      panY: imagePan.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveImageDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = imageDrag.current;
    if (
      !drag ||
      drag.pointerId !== event.pointerId ||
      (event.pointerType === 'touch' && touchPoints.current.size > 1)
    )
      return;
    setImagePan(
      constrainImagePan(
        { x: drag.panX + event.clientX - drag.x, y: drag.panY + event.clientY - drag.y },
        imageZoom,
      ),
    );
  };
  const endImageDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (imageDrag.current?.pointerId === event.pointerId) imageDrag.current = undefined;
  };
  return {
    imageZoom,
    imagePan,
    zoomOrigin,
    activeMedia,
    fullImage,
    touchPoints,
    onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
      startTouchZoom(event);
      startImageDrag(event);
    },
    onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
      moveTouchZoom(event);
      moveImageDrag(event);
    },
    onPointerEnd(event: React.PointerEvent<HTMLDivElement>) {
      endTouchZoom(event);
      endImageDrag(event);
    },
  };
}
