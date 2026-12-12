import { useEffect, useRef, useState } from 'react';

const VIEW_SIZE = 280;
const OUTPUT_SIZE = 560;

const ImageCropper = ({ imageUrl, onCancel, onCrop }) => {
  const imageRef = useRef(null);
  const dragRef = useRef(null);
  const [dimensions, setDimensions] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const baseScale = dimensions
    ? Math.max(VIEW_SIZE / dimensions.width, VIEW_SIZE / dimensions.height)
    : 1;
  const imageWidth = dimensions ? dimensions.width * baseScale * zoom : VIEW_SIZE;
  const imageHeight = dimensions ? dimensions.height * baseScale * zoom : VIEW_SIZE;

  useEffect(() => {
    const image = imageRef.current;
    if (!image) return;
    const handleLoad = () => {
      setDimensions({ width: image.naturalWidth, height: image.naturalHeight });
      setZoom(1);
      setOffset({
        x: (VIEW_SIZE - image.naturalWidth * Math.max(VIEW_SIZE / image.naturalWidth, VIEW_SIZE / image.naturalHeight)) / 2,
        y: (VIEW_SIZE - image.naturalHeight * Math.max(VIEW_SIZE / image.naturalWidth, VIEW_SIZE / image.naturalHeight)) / 2,
      });
    };
    image.addEventListener('load', handleLoad);
    if (image.complete && image.naturalWidth) handleLoad();
    return () => image.removeEventListener('load', handleLoad);
  }, [imageUrl]);

  const clampOffset = (next, nextZoom = zoom) => {
    if (!dimensions) return next;
    const width = dimensions.width * baseScale * nextZoom;
    const height = dimensions.height * baseScale * nextZoom;
    return {
      x: Math.min(0, Math.max(VIEW_SIZE - width, next.x)),
      y: Math.min(0, Math.max(VIEW_SIZE - height, next.y)),
    };
  };

  const handlePointerDown = (event) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { x: event.clientX, y: event.clientY, offset };
  };

  const handlePointerMove = (event) => {
    if (!dragRef.current) return;
    const drag = dragRef.current;
    setOffset(clampOffset({
      x: drag.offset.x + event.clientX - drag.x,
      y: drag.offset.y + event.clientY - drag.y,
    }));
  };

  const handleZoom = (value) => {
    const nextZoom = Number(value);
    const ratio = nextZoom / zoom;
    const center = VIEW_SIZE / 2;
    setOffset(clampOffset({
      x: center - (center - offset.x) * ratio,
      y: center - (center - offset.y) * ratio,
    }, nextZoom));
    setZoom(nextZoom);
  };

  const saveCrop = async () => {
    if (!dimensions || !imageRef.current) return;
    setSaving(true);
    setError('');
    try {
      const canvas = document.createElement('canvas');
      canvas.width = OUTPUT_SIZE;
      canvas.height = OUTPUT_SIZE;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Image editing is unavailable in this browser.');
      const scale = OUTPUT_SIZE / VIEW_SIZE;
      context.drawImage(
        imageRef.current,
        offset.x * scale,
        offset.y * scale,
        imageWidth * scale,
        imageHeight * scale,
      );
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
      if (!blob) throw new Error('Could not create the cropped photo.');
      onCrop(blob);
    } catch (cropError) {
      setError(cropError.message || 'Could not crop the photo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl dark:bg-slate-950">
        <h2 className="text-xl font-semibold text-slate-900 dark:text-white">Crop member photo</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Drag to adjust top, bottom, left, and right. Use zoom to frame the photo.</p>
        <div
          className="mx-auto my-5 touch-none overflow-hidden rounded-2xl border-2 border-sky-500 bg-slate-100"
          style={{ width: VIEW_SIZE, height: VIEW_SIZE, cursor: 'move' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={() => { dragRef.current = null; }}
          onPointerCancel={() => { dragRef.current = null; }}
        >
          <img
            ref={imageRef}
            src={imageUrl}
            alt="Crop preview"
            draggable="false"
            className="pointer-events-none max-w-none select-none"
            style={{ width: imageWidth, height: imageHeight, transform: `translate(${offset.x}px, ${offset.y}px)` }}
          />
        </div>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
          Zoom
          <input
            type="range"
            min="1"
            max="3"
            step="0.01"
            value={zoom}
            onChange={(event) => handleZoom(event.target.value)}
            className="mt-2 w-full"
          />
        </label>
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" onClick={onCancel} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
          <button type="button" onClick={saveCrop} disabled={!dimensions || saving} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {saving ? 'Saving…' : 'Crop & Save'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ImageCropper;
