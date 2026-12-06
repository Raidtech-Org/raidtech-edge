// Easter egg of the Cartouches view: a long press on a cartridge in the rack opens it big, like a card pulled from a
// booster. Dragging tilts it (it follows the finger, then settles back when let go); a favourite has a holographic foil
// that slides with the tilt. A tap (no drag) closes it. Everything moves by transform only, nothing loops.
import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { tr } from "../../../apps/widget/src/i18n.ts";
import type { GameView } from "../types.ts";

/** Hold this long (ms) without moving to open the cartridge. */
export const HOLD_MS = 450;
/** Moving the finger further than this (px) before then is a scroll, not a hold. */
export const HOLD_SLOP = 10;
/** Most the card tilts either way (degrees). */
const MAX_TILT = 18;
const TAP_SLOP = 8;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Long-press detection for one element: `bind(id)` gives the pointer handlers; `fired()` says whether the last
 * press opened something (the click that follows must not count as a tap).
 */
export function useHold(onHold: (id: string) => void) {
  const t = useRef(0);
  const at = useRef<{ x: number; y: number } | null>(null);
  const done = useRef(false);
  useEffect(() => () => clearTimeout(t.current), []);
  const stop = () => {
    clearTimeout(t.current);
    at.current = null;
  };
  return {
    fired: () => {
      const f = done.current;
      done.current = false;
      return f;
    },
    bind: (id: string) => ({
      onPointerDown: (e: PointerEvent) => {
        stop();
        done.current = false;
        at.current = { x: e.clientX, y: e.clientY };
        t.current = window.setTimeout(() => {
          done.current = true;
          at.current = null;
          onHold(id);
        }, HOLD_MS);
      },
      onPointerMove: (e: PointerEvent) => {
        const a = at.current;
        if (a && Math.hypot(e.clientX - a.x, e.clientY - a.y) > HOLD_SLOP) stop();
      },
      onPointerUp: stop,
      onPointerCancel: stop,
      onPointerLeave: stop,
      // A touch held down would open the browser's menu.
      onContextMenu: (e: Event) => e.preventDefault(),
    }),
  };
}

export function Inspect({ game, children, onClose }: { game: GameView; children: ComponentChildren; onClose: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const foil = useRef<HTMLSpanElement>(null);
  const glare = useRef<HTMLSpanElement>(null);
  const down = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const tapped = useRef(false);

  const tilt = (rx: number, ry: number, settle: boolean) => {
    const c = card.current;
    if (!c) return;
    c.classList.toggle("settle", settle);
    c.style.transform = `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
    // The foil and the light slide the other way from the tilt, so the shine moves across the card.
    const fx = (-ry / MAX_TILT) * 22;
    const fy = (rx / MAX_TILT) * 22;
    for (const el of [foil.current, glare.current]) {
      if (!el) continue;
      el.classList.toggle("settle", settle);
      el.style.transform = `translate(${fx.toFixed(2)}%, ${fy.toFixed(2)}%)`;
    }
  };

  const follow = (e: PointerEvent) => {
    const c = card.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    // Where the finger is from the card's centre, -1..1 (beyond the card it keeps the most tilt).
    const nx = clamp((e.clientX - (r.left + r.width / 2)) / (r.width / 2), -1, 1);
    const ny = clamp((e.clientY - (r.top + r.height / 2)) / (r.height / 2), -1, 1);
    tilt(-ny * MAX_TILT, nx * MAX_TILT, false);
  };

  return (
    <div
      class="ep-inspect"
      role="dialog"
      aria-label={game.name}
      onPointerDown={(e) => {
        down.current = { x: e.clientX, y: e.clientY, moved: false };
        (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = down.current;
        if (!d) return;
        if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_SLOP) d.moved = true;
        if (d.moved) follow(e);
      }}
      onPointerUp={() => {
        const d = down.current;
        down.current = null;
        tapped.current = !!d && !d.moved;
        if (!tapped.current) tilt(0, 0, true);
      }}
      // Closing on the click (not the pointer up) keeps that click from landing on the rack underneath.
      onClick={() => tapped.current && onClose()}
      onPointerCancel={() => {
        down.current = null;
        tilt(0, 0, true);
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div class="ep-inspect-pop">
        <div class={`ep-inspect-card${game.favorite ? " shiny" : ""}`} ref={card}>
          {children}
          {game.favorite && (
            <span class="ep-holo" aria-hidden="true">
              <span ref={foil} />
            </span>
          )}
          <span class="ep-sheen" aria-hidden="true">
            <span ref={glare} />
          </span>
        </div>
      </div>
      <p class="ep-inspect-hint">{tr("Drag to tilt · tap to close", "Glisse pour l'incliner · touche pour fermer")}</p>
    </div>
  );
}
