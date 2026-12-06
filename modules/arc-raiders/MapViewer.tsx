// The in-game map of a destination, whole, over the Conditions page: drag to move, pinch or double tap to zoom.
import { useEffect, useRef, useState } from "preact/hooks";
import { tr } from "../../apps/widget/src/i18n.ts";
import { CloseIcon } from "../../apps/widget/src/icons.tsx";

const MAX = 6;

export function MapViewer({ src, title, onClose }: { src: string; title: string; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  // Scale and offset of the picture in the box (scale 1 = the whole map fits).
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const [fit, setFit] = useState({ w: 0, h: 0, k: 1 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef(0);

  const measure = () => {
    const b = box.current;
    const i = img.current;
    if (!b || !i || !i.naturalWidth) return;
    const k = Math.min(b.clientWidth / i.naturalWidth, b.clientHeight / i.naturalHeight);
    setFit({ w: b.clientWidth, h: b.clientHeight, k });
  };
  useEffect(() => {
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  /** Keeps the map on screen: centred when smaller than the box, edges no further in than the box's. */
  const clamp = (s: number, x: number, y: number) => {
    const i = img.current;
    if (!i) return { s, x, y };
    const w = i.naturalWidth * fit.k * s;
    const h = i.naturalHeight * fit.k * s;
    const cx = (fit.w - w) / 2;
    const cy = (fit.h - h) / 2;
    return {
      s,
      x: w <= fit.w ? cx : Math.min(0, Math.max(fit.w - w, x)),
      y: h <= fit.h ? cy : Math.min(0, Math.max(fit.h - h, y)),
    };
  };
  /** Zoom to `s` keeping the box point (px, py) still. */
  const zoomAt = (v: typeof view, s: number, px: number, py: number) => {
    const ns = Math.max(1, Math.min(MAX, s));
    return clamp(ns, px - ((px - v.x) * ns) / v.s, py - ((py - v.y) * ns) / v.s);
  };
  useEffect(() => setView((v) => clamp(v.s, v.x, v.y)), [fit]);

  const local = (e: PointerEvent | WheelEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const down = (e: PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, local(e));
    const now = Date.now();
    if (pointers.current.size === 1 && now - lastTap.current < 300) {
      const p = local(e);
      setView((v) => (v.s > 1.5 ? clamp(1, 0, 0) : zoomAt(v, 3, p.x, p.y)));
      lastTap.current = 0;
    } else lastTap.current = now;
  };
  const move = (e: PointerEvent) => {
    const ps = pointers.current;
    const before = ps.get(e.pointerId);
    if (!before) return;
    const p = local(e);
    if (ps.size === 1) {
      setView((v) => clamp(v.s, v.x + p.x - before.x, v.y + p.y - before.y));
    } else if (ps.size === 2) {
      const other = [...ps.entries()].find(([id]) => id !== e.pointerId)![1];
      const d0 = Math.hypot(before.x - other.x, before.y - other.y);
      const d1 = Math.hypot(p.x - other.x, p.y - other.y);
      if (d0 > 0) setView((v) => zoomAt(v, (v.s * d1) / d0, (p.x + other.x) / 2, (p.y + other.y) / 2));
    }
    ps.set(e.pointerId, p);
  };
  const up = (e: PointerEvent) => pointers.current.delete(e.pointerId);
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    const p = local(e);
    setView((v) => zoomAt(v, v.s * (e.deltaY < 0 ? 1.25 : 0.8), p.x, p.y));
  };

  const scale = fit.k * view.s;
  return (
    <div class="ar-mapview" role="dialog" aria-label={title}>
      <div
        ref={box}
        class="ar-mapview-box"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onWheel={wheel}
      >
        <img
          ref={img}
          src={src}
          alt=""
          draggable={false}
          onLoad={measure}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${scale})` }}
        />
      </div>
      <header class="ar-mapview-top">
        <strong>{title}</strong>
        <small>{tr("Drag to move · pinch or double tap to zoom", "Glisse pour déplacer · pince ou touche deux fois pour zoomer")}</small>
        <button class="ar-mapview-close" onClick={onClose} aria-label={tr("Close", "Fermer")}>
          <CloseIcon />
        </button>
      </header>
    </div>
  );
}
