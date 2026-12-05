// Lunes: the selected game big in the centre, the others as equal moons on one elliptical orbit around it. Drag along
// the orbit (it keeps going, then settles on a place), the rotate buttons or the wheel turn it; with more games than
// places the orbit is a conveyor and games come in and leave through a gate at the bottom. A tap on a moon swaps it with
// the centre (only those two change place), a tap on the centre opens it. Geometry: orbit.ts (moons never overlap).
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { HUB_HTTP } from "../../../apps/widget/src/hub.ts";
import { tr } from "../../../apps/widget/src/i18n.ts";
import { nearestArc, placeMoons, planOrbit, pointAt } from "../orbit.ts";
import type { GameView } from "../types.ts";
import { pickSelected } from "../viewlogic.ts";
import { List } from "./List.tsx";
import {
  dragArc,
  dragPlaces,
  glideAt,
  glideMs,
  normOffset,
  PHASE,
  placeSpacing,
  progressOf,
  releaseGlide,
  ringOrder,
  swapCentre,
  TURN_BTN,
  turnSpots,
  velocityOf,
  WHEEL_PX,
  type Glide,
} from "./moonmath.ts";
import { useBox } from "./pager.tsx";
import { Badges, Cover, SessionClock } from "./parts.tsx";
import { TAP_SLOP } from "./stepmath.ts";
import type { ViewProps } from "./types.ts";

/**
 * The art cropped to the disc: the centre game its hero, an orbit moon (a small disc that glides) its header, then its
 * cover, else the letter tile. A broken file falls to the next one.
 */
function MoonArt({ game, big }: { game: GameView; big?: boolean }) {
  const list = (big ? [game.hero, game.header, game.cover] : [game.header, game.cover]).filter((s): s is string => !!s);
  const [failed, setFailed] = useState(0);
  const key = list.join("|");
  useEffect(() => setFailed(0), [key]);
  const src = list[failed];
  if (src) return <img class="ep-cover-img" src={HUB_HTTP + src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed((n) => n + 1)} />;
  return <Cover game={{ ...game, cover: undefined }} small />;
}

function TurnIcon({ back }: { back: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style={back ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M20 12a8 8 0 1 1-2.34-5.66" />
      <path d="M20 4v5h-5" />
    </svg>
  );
}

interface Drag {
  id: number;
  x0: number;
  y0: number;
  /** Where the finger holds the orbit (arc length) and its last position (client px). */
  u: number;
  px: number;
  py: number;
  /** Past the tap slop: the orbit follows the finger (and the click it ends with is swallowed). */
  on: boolean;
  /** The finger caught a glide: it must settle even if this turns out to be a tap. */
  caught: boolean;
  samples: { t: number; offset: number }[];
}

export function Moons(props: ViewProps) {
  const { games, running, calm, memory, open } = props;
  const ref = useRef<HTMLDivElement>(null);
  const box = useBox(ref);
  const plan = useMemo(() => (box.w > 0 && box.h > 0 ? planOrbit(box.w, box.h) : null), [box.w, box.h]);
  const spots = useMemo(() => (plan && !plan.fallback ? turnSpots(plan) : null), [plan]);
  const [, redraw] = useState(0);
  // The two games that just swapped: they pop in their new places (once).
  const [swapped, setSwapped] = useState<readonly string[]>([]);
  const byId = useMemo(() => new Map(games.map((g) => [g.id, g])), [games]);
  useEffect(() => {
    if (!swapped.length) return;
    const t = setTimeout(() => setSwapped([]), 450);
    return () => clearTimeout(t);
  }, [swapped]);
  // Only the moons of the first display arrive with the library's stagger, not those entering later through the gate.
  const shownOnce = useRef(false);
  const intro = !!plan && !shownOnce.current;
  useEffect(() => {
    if (plan) shownOnce.current = true;
  });

  // Centre and orbit order, kept across hub updates: the centre if still there (else the lead game), the others in
  // their orbit order with games gone dropped and new ones at their list position.
  const centre = pickSelected(games, memory);
  const order = useMemo(() => (centre ? ringOrder(games.map((g) => g.id), centre.id, memory.ring) : []), [games, centre?.id, memory.ring]);
  memory.selected = centre?.id;
  memory.ring = order;
  const n = order.length;

  const calmRef = useRef(calm);
  calmRef.current = calm;
  // -1: the first render folds the remembered offset onto a place too (the library may have changed behind a sheet).
  const nRef = useRef(-1);
  const glide = useRef<{ g: Glide; t0: number } | null>(null);
  const raf = useRef(0);
  const drag = useRef<Drag | null>(null);
  const dragged = useRef(false);
  const wheel = useRef({ acc: 0, at: 0 });

  // A new library size: the glide's places no longer mean the same, so stop on a whole place within the new count.
  if (nRef.current !== n) {
    nRef.current = n;
    glide.current = null;
    drag.current = null;
    memory.offset = normOffset(Math.round(memory.offset ?? 0), n);
  }
  const offset = memory.offset ?? 0;

  const settle = (to: number) => {
    glide.current = null;
    memory.offset = normOffset(to, nRef.current);
    redraw((x) => x + 1);
  };
  // The frame loop runs only while a glide is on; seeing calm, it lands on the target at once.
  const frame = (now: number) => {
    raf.current = 0;
    const cur = glide.current;
    if (!cur) return;
    if (calmRef.current) return settle(cur.g.to);
    const at = glideAt(cur.g, now - cur.t0);
    if (at.done) return settle(cur.g.to);
    memory.offset = at.offset;
    redraw((x) => x + 1);
    raf.current = requestAnimationFrame(frame);
  };
  const glideTo = (g: Glide) => {
    if (calmRef.current || !(g.ms > 0) || g.from === g.to) return settle(g.to);
    glide.current = { g, t0: performance.now() };
    if (!raf.current) raf.current = requestAnimationFrame(frame);
  };
  /** One place per step (+1 brings the next games in), from where the orbit is heading. */
  const turn = (steps: number) => {
    if (n <= 0) return;
    const from = memory.offset ?? 0;
    const to = (glide.current ? glide.current.g.to : Math.round(from)) + steps;
    glideTo({ from, to, ms: glideMs(to - from) });
  };

  // Calm turned on mid-glide: land now (the loop would too, at its next frame).
  useEffect(() => {
    if (calm && glide.current) settle(glide.current.g.to);
  }, [calm]);
  // Leaving (a sheet opened): stop the loop, and come back on the place the orbit was heading to.
  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
      if (glide.current) memory.offset = normOffset(glide.current.g.to, nRef.current);
      else if (drag.current?.on) memory.offset = normOffset(Math.round(memory.offset ?? 0), nRef.current);
      glide.current = null;
    },
    [],
  );

  const active = !!plan && !plan.fallback && n > 0;
  const spacing = plan && n > 0 ? placeSpacing(plan, n) : 0;

  const finish = (e: PointerEvent, release: boolean) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    const at = memory.offset ?? 0;
    if (d.on) {
      if (calmRef.current || !release) settle(Math.round(at));
      else glideTo(releaseGlide(at, velocityOf(d.samples)));
    } else if (d.caught) glideTo({ from: at, to: Math.round(at), ms: glideMs(Math.round(at) - at) });
  };

  const handlers = active
    ? {
        onPointerDown: (e: PointerEvent) => {
          if (e.pointerType === "mouse" && e.button !== 0) return;
          // The rotate buttons are not a grab: pressing one must not catch the glide it is adding a step to.
          if ((e.target as Element | null)?.closest?.(".ep-turn")) return;
          const el = ref.current;
          if (!el || !plan) return;
          dragged.current = false;
          const r = el.getBoundingClientRect();
          const caught = !!glide.current;
          // A finger on a turning orbit catches it where it is.
          glide.current = null;
          const now = performance.now();
          drag.current = {
            id: e.pointerId,
            x0: e.clientX,
            y0: e.clientY,
            u: nearestArc(plan, e.clientX - r.left, e.clientY - r.top),
            px: e.clientX,
            py: e.clientY,
            on: false,
            caught,
            samples: [{ t: now, offset: memory.offset ?? 0 }],
          };
          if (caught) redraw((x) => x + 1);
        },
        onPointerMove: (e: PointerEvent) => {
          const d = drag.current;
          if (!d || e.pointerId !== d.id || !plan) return;
          if (!d.on) {
            // Within the slop it is still a tap (a slightly sloppy one counts).
            if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < TAP_SLOP) return;
            d.on = true;
            dragged.current = true;
            // Ours until it is released, even outside the view.
            try {
              ref.current?.setPointerCapture(e.pointerId);
            } catch {
              /* the pointer is already gone */
            }
          }
          const du = dragArc(plan, d.u, e.clientX - d.px, e.clientY - d.py);
          d.px = e.clientX;
          d.py = e.clientY;
          d.u = (d.u + du) % plan.length;
          memory.offset = (memory.offset ?? 0) + dragPlaces(du, spacing);
          d.samples.push({ t: performance.now(), offset: memory.offset });
          if (d.samples.length > 16) d.samples.shift();
          redraw((x) => x + 1);
        },
        onPointerUp: (e: PointerEvent) => finish(e, true),
        onPointerCancel: (e: PointerEvent) => finish(e, false),
        // A finger that caught a glide and slid off before the slop never started a drag: settle on a place anyway.
        onPointerLeave: (e: PointerEvent) => {
          if (drag.current && !drag.current.on) finish(e, false);
        },
        onLostPointerCapture: (e: PointerEvent) => finish(e, false),
        // A drag must not swap a moon or open the centre. Keyboard clicks (detail 0) are never a drag's.
        onClickCapture: (e: MouseEvent) => {
          if (dragged.current && e.detail !== 0) {
            dragged.current = false;
            e.stopPropagation();
            e.preventDefault();
          }
        },
        onWheel: (e: WheelEvent) => {
          e.preventDefault();
          const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? box.h : 1;
          const delta = (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * unit;
          const w = wheel.current;
          if (e.timeStamp - w.at > 400) w.acc = 0;
          w.at = e.timeStamp;
          w.acc += delta;
          const steps = Math.trunc(w.acc / WHEEL_PX);
          if (steps) {
            w.acc -= steps * WHEEL_PX;
            turn(steps);
          }
        },
      }
    : {};

  const swap = (moon: string) => {
    if (!centre || moon === centre.id) return;
    memory.ring = swapCentre(order, centre.id, moon);
    memory.selected = moon;
    setSwapped([moon, centre.id]);
  };

  if (!centre) return <div class="ep-moons" ref={ref} />;
  if (plan?.fallback)
    return (
      <div class="ep-moons fallback" ref={ref}>
        <List {...props} />
      </div>
    );

  const items = plan && n > 0 ? placeMoons(plan, n, offset - PHASE) : [];
  const conveyor = !!plan && n > plan.slots - 1;
  const isRun = (g: GameView) => running?.id === g.id;
  const pop = (id: string) => (swapped.includes(id) ? " ep-moon-pop" : "");
  const W = plan ? Math.max(plan.moon, plan.labelW) : 0;
  const plate = plan ? { maxWidth: `${plan.labelW}px`, height: `${plan.labelH}px`, lineHeight: `${plan.labelH}px`, marginTop: `${plan.gap}px`, fontSize: `${Math.round(plan.labelH * 0.5)}px` } : {};

  let body = null;
  if (plan) {
    const c = plan.center;
    const Wc = Math.max(c.size, c.labelW);
    const p = progressOf(offset, n);
    const e = plan.ellipse;
    const [gx, gy] = pointAt(plan, 0);
    const ringR = c.size / 2 + 3.5;

    body = (
      <>
        <svg class="ep-orbit" width={plan.w} height={plan.h} viewBox={`0 0 ${plan.w} ${plan.h}`} aria-hidden="true">
          <ellipse cx={e.cx} cy={e.cy} rx={e.rx} ry={e.ry} />
          {conveyor && (
            <g class="ep-gate">
              <line x1={gx - plan.moon * 0.42} x2={gx - plan.moon * 0.42} y1={gy - plan.moon * 0.3} y2={gy + plan.moon * 0.3} />
              <line x1={gx + plan.moon * 0.42} x2={gx + plan.moon * 0.42} y1={gy - plan.moon * 0.3} y2={gy + plan.moon * 0.3} />
            </g>
          )}
        </svg>

        {items.map((m, i) => {
          const g = byId.get(order[m.index]!);
          if (!g) return null;
          const away = m.opacity < 0.5;
          return (
            <div
              key={g.id}
              class={`ep-moon${away ? " away" : ""}${isRun(g) ? " running" : ""}`}
              style={{ width: `${W}px`, transform: `translate(${m.x - W / 2}px, ${m.y - plan.moon / 2}px)`, opacity: m.opacity }}
            >
              <button class={`ep-moon-btn ep-press${intro ? " ep-in" : ""}${pop(g.id)}`} style={{ "--i": i }} tabIndex={away ? -1 : 0} aria-label={g.name} onClick={() => swap(g.id)}>
                <span class="ep-cover ep-moon-disc" style={{ width: `${plan.moon}px`, height: `${plan.moon}px` }}>
                  <MoonArt game={g} />
                </span>
                <span class="ep-moon-name" style={plate}>
                  {g.name}
                </span>
              </button>
            </div>
          );
        })}

        <div class={`ep-moon centre${isRun(centre) ? " running" : ""}`} style={{ width: `${Wc}px`, transform: `translate(${c.x - Wc / 2}px, ${c.y - c.size / 2}px)` }}>
          <button key={centre.id} class={`ep-moon-btn ep-press${intro ? " ep-in" : ""}${pop(centre.id)}`} aria-label={centre.name} onClick={() => open(centre.id)}>
            <span class="ep-moon-core" style={{ width: `${c.size}px`, height: `${c.size}px` }}>
              <span class="ep-cover ep-moon-disc">
                <MoonArt game={centre} big />
                {isRun(centre) && (
                  <span class="ep-playing">
                    <i class="ep-dot" />
                    {tr("Playing", "En jeu")} · <SessionClock since={running?.since ?? 0} />
                  </span>
                )}
              </span>
              <span class="ep-moon-badges">
                <Badges game={centre} />
              </span>
              {n > 0 && (
                <svg class="ep-moon-progress" width={c.size + 12} height={c.size + 12} viewBox={`0 0 ${c.size + 12} ${c.size + 12}`} aria-hidden="true">
                  <circle class="track" cx={c.size / 2 + 6} cy={c.size / 2 + 6} r={ringR} />
                  {p > 0.0005 && <circle class="done" cx={c.size / 2 + 6} cy={c.size / 2 + 6} r={ringR} pathLength={1} stroke-dasharray={`${p} 1`} />}
                </svg>
              )}
            </span>
            <span class="ep-moon-name big" style={{ maxWidth: `${c.labelW}px`, height: `${c.labelH}px`, lineHeight: `${c.labelH}px`, marginTop: `${plan.gap}px`, fontSize: `${Math.round(c.labelH * 0.52)}px` }}>
              {centre.name}
            </span>
          </button>
        </div>

        {n > 0 && spots && (
          <>
            <button
              class="ep-arrow ep-turn ep-press"
              style={{ left: `${spots.prev.x - TURN_BTN / 2}px`, top: `${spots.prev.y - TURN_BTN / 2}px` }}
              onClick={() => turn(1)}
              aria-label={tr("Turn the orbit counter-clockwise", "Tourner l'orbite dans le sens antihoraire")}
            >
              <TurnIcon back />
            </button>
            <button
              class="ep-arrow ep-turn ep-press"
              style={{ left: `${spots.next.x - TURN_BTN / 2}px`, top: `${spots.next.y - TURN_BTN / 2}px` }}
              onClick={() => turn(-1)}
              aria-label={tr("Turn the orbit clockwise", "Tourner l'orbite dans le sens horaire")}
            >
              <TurnIcon back={false} />
            </button>
          </>
        )}
      </>
    );
  }

  return (
    <div class="ep-moons" ref={ref} {...handlers}>
      {body}
    </div>
  );
}
