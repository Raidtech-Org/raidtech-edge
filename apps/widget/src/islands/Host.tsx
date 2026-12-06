/**
 * The Edge Islands, drawn by the interface (Raidtech Edge Hub 0.16+). Each Edge only describes its island with a
 * `useIsland` hook (see IslandSpec in ../modules/types.ts): a probe per Edge publishes that description, and the host
 * draws the pills from shared building blocks, arbitrates between Edges, places them where they cover no button or
 * text (dodge.ts), animates them and applies the user's island settings. Edges that still give their own `Island`
 * component are shown inside the host too (placed and hidden with the others, not arbitrated).
 */
import { Component, type ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { requestAddonTab } from "../addons.ts";
import { useLite } from "../hooks.ts";
import { tr } from "../i18n.ts";
import type { AddonRegistration, IslandAction, IslandLeading, IslandPerson, IslandSpec, WidgetModule } from "../modules/types.ts";
import { useNav } from "../shell/nav.ts";
import { useIslandDodge } from "./dodge.ts";
import { fitIslands, type FitResult } from "./fit.ts";
import { dismissIsland, islandRank, islandsFor, publishIsland, useIslandStore, type IslandEntry } from "./store.ts";
import "./islands.css";

/** An Edge's island code failing never takes the screen down: it just shows nothing. */
class Guard extends Component<{ id: string; children: ComponentChildren }, { failed: boolean }> {
  state = { failed: false };
  componentDidCatch(err: unknown) {
    console.warn(`island of ${this.props.id}:`, err);
    this.setState({ failed: true });
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Runs one Edge's useIsland and publishes what it describes. Renders nothing. */
function Probe({ source, name, module, order, color, use, before, go }: {
  source: string;
  name: string;
  module: string;
  order: number;
  color?: string;
  use: () => IslandSpec | null | undefined;
  before?: () => void;
  go(id: string): void;
}) {
  const spec = use() ?? null;
  useLayoutEffect(() => {
    publishIsland(
      source,
      spec && typeof spec.key === "string"
        ? {
            source,
            name,
            module,
            order,
            color,
            spec,
            open: () => {
              spec.onOpen?.();
              before?.();
              go(module);
            },
          }
        : null,
    );
  });
  useEffect(() => () => publishIsland(source, null), [source]);
  return null;
}

/**
 * The probes of every Edge and add-on that describes its island. Kept apart from the host so a host re-render
 * never runs them again (they only re-render on their own state).
 */
export function IslandProbes({ modules, addons, go }: { modules: WidgetModule[]; addons: AddonRegistration[]; go(id: string): void }) {
  return (
    <>
      {modules.map((m, i) =>
        m.useIsland ? (
          <Guard key={m.id} id={m.id}>
            <Probe source={m.id} name={m.name} module={m.id} order={i} color={m.color} use={m.useIsland} go={go} />
          </Guard>
        ) : null,
      )}
      {addons.map((a) => {
        const i = modules.findIndex((m) => m.id === a.parent);
        return a.useIsland && i >= 0 ? (
          <Guard key={a.id} id={a.id}>
            <Probe source={a.id} name={a.tab.label()} module={a.parent} order={i + 0.5} color={modules[i]?.color} use={a.useIsland} before={() => requestAddonTab(a.parent, a.id)} go={go} />
          </Guard>
        ) : null;
      })}
    </>
  );
}

// ---------- building blocks ----------

const MAX_FACES = 5;
const SPEAKER_HOLD_MS = 2500;

/** A hidden speaker takes the first place, and keeps it a moment after their last word. */
function useShownFaces(people: IslandPerson[]) {
  const pinned = useRef(new Map<string, { at: number; live: boolean }>());
  const [, tick] = useState(0);
  const now = Date.now();
  const map = pinned.current;
  const hidden = people.slice(MAX_FACES);
  for (const u of hidden) {
    const p = map.get(u.id);
    if (u.speaking) {
      if (!p?.live) map.set(u.id, { at: now, live: true });
    } else if (p?.live) map.set(u.id, { at: now, live: false });
  }
  for (const [id, p] of map) if (!hidden.some((u) => u.id === id) || (!p.live && now - p.at > SPEAKER_HOLD_MS)) map.delete(id);
  const held = [...map.values()].some((p) => !p.live);
  useEffect(() => {
    if (!held) return;
    const t = setTimeout(() => tick((n) => n + 1), SPEAKER_HOLD_MS + 50);
    return () => clearTimeout(t);
  });
  const rank = (p: { at: number; live: boolean }) => (p.live ? 2e13 : 0) + p.at;
  const first = [...map.entries()].sort((a, b) => rank(b[1]) - rank(a[1])).flatMap(([id]) => people.find((u) => u.id === id) ?? []);
  return [...first, ...people.filter((u) => !first.includes(u))].slice(0, MAX_FACES);
}

function Face({ p }: { p: IslandPerson }) {
  return (
    <span class={`hisl-face${p.speaking ? " speaking" : ""}`}>
      {p.avatar ? <img src={p.avatar} alt="" draggable={false} /> : <span>{p.name.slice(0, 1).toUpperCase()}</span>}
    </span>
  );
}

function Faces({ people }: { people: IslandPerson[] }) {
  const shown = useShownFaces(people);
  const more = people.length - shown.length;
  return (
    <span class="hisl-faces">
      {shown.map((p) => (
        <Face key={p.id} p={p} />
      ))}
      {more > 0 && <span class="hisl-more">+{more}</span>}
    </span>
  );
}

function Leading({ l }: { l: IslandLeading }) {
  if ("faces" in l) return <Faces people={l.faces} />;
  if ("image" in l) {
    const ring = typeof l.ring === "number" ? Math.max(0, Math.min(1, l.ring)) : undefined;
    return (
      <span
        class={`hisl-pic${l.poster ? " poster" : l.round === false && ring === undefined ? "" : " round"}${ring !== undefined ? " ringed" : ""}`}
        style={ring !== undefined ? { "--ring": `${ring * 100}%` } : undefined}
      >
        <img src={l.image} alt="" draggable={false} />
      </span>
    );
  }
  if ("icon" in l)
    return (
      <span class="hisl-icon" style={l.color ? { color: l.color } : undefined}>
        <l.icon />
      </span>
    );
  return (
    <span class="hisl-meters">
      {l.meters.map((m, i) => (
        <span key={i} class="hisl-meter" title={m.label}>
          <span style={{ width: `${Math.max(0, Math.min(100, m.value))}%`, background: m.color }} />
        </span>
      ))}
    </span>
  );
}

/** The first picture of an island, small, for its dot and the recent list. */
export function LeadingDot({ l }: { l?: IslandLeading }) {
  if (!l) return <span class="hisl-dot-fill" />;
  if ("faces" in l) {
    const p = l.faces.find((f) => f.speaking) ?? l.faces[0];
    return p ? <Face p={p} /> : <span class="hisl-dot-fill" />;
  }
  if ("meters" in l) return <span class="hisl-dot-fill" style={{ background: l.meters[0]?.color }} />;
  return <Leading l={l} />;
}

const two = (n: number) => String(n).padStart(2, "0");

function Clock({ since, short }: { since: number; short?: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  const h = Math.floor(s / 3600);
  if (short) return <span class="hisl-clock short">{`${h}:${two(Math.floor(s / 60) % 60)}`}</span>;
  return <span class="hisl-clock">{h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`}</span>;
}

function ActionButton({ a }: { a: IslandAction }) {
  const { toast } = useNav();
  const timer = useRef<number>();
  const held = useRef(false);
  const [holding, setHolding] = useState(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const cls = `hisl-btn${a.tone && a.tone !== "default" ? ` ${a.tone}` : ""}${a.pressed ? " pressed" : ""}${a.pulse ? " pulse" : ""}${holding ? " holding" : ""}`;
  if (!a.onHold)
    return (
      <button class={cls} aria-label={a.label} aria-pressed={a.pressed} onClick={(e) => (e.stopPropagation(), a.onTap?.())}>
        <a.icon />
      </button>
    );
  const ms = a.holdMs ?? 700;
  const end = (cancel: boolean) => {
    clearTimeout(timer.current);
    const was = timer.current !== undefined;
    timer.current = undefined;
    setHolding(false);
    if (held.current) held.current = false;
    else if (was && !cancel) {
      if (a.onTap) a.onTap();
      else if (a.holdHint) toast(a.holdHint);
    }
  };
  return (
    <button
      class={cls}
      aria-label={a.label}
      style={{ "--hold": `${ms}ms` }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        e.stopPropagation();
        try {
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        } catch {
          /* a pointer the browser does not know (synthetic): the hold still works */
        }
        held.current = false;
        setHolding(true);
        timer.current = window.setTimeout(() => {
          held.current = true;
          timer.current = undefined;
          a.onHold?.();
        }, ms);
      }}
      onPointerUp={() => end(false)}
      onPointerCancel={() => end(true)}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && a.onHold?.()}
    >
      <a.icon />
    </button>
  );
}

// ---------- the pill ----------

/** Swiping a pill away (up at the top, down at the bottom, or sideways): it follows the finger, then goes. */
function useSwipe(onAway: () => void, bottom: boolean) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const moved = useRef(false);
  const [d, setD] = useState<{ x: number; y: number } | null>(null);
  const away = (x: number, y: number) => Math.abs(x) > 70 || (bottom ? y > 40 : y < -40);
  return {
    moved,
    style: d ? { translate: `${d.x}px ${d.y}px`, opacity: Math.max(0.2, 1 - (Math.abs(d.x) + Math.abs(d.y)) / 160), transition: "none" } : undefined,
    handlers: {
      onPointerDown: (e: PointerEvent) => {
        start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
        moved.current = false;
      },
      onPointerMove: (e: PointerEvent) => {
        const s = start.current;
        if (!s || s.id !== e.pointerId) return;
        const x = e.clientX - s.x;
        const y = e.clientY - s.y;
        if (!moved.current && Math.hypot(x, y) < 12) return;
        moved.current = true;
        // Only away from the screen's middle; a pull the other way barely moves.
        setD({ x, y: bottom ? Math.max(y, -6) : Math.min(y, 6) });
      },
      onPointerUp: (e: PointerEvent) => {
        const s = start.current;
        start.current = null;
        setD(null);
        if (s && moved.current && away(e.clientX - s.x, e.clientY - s.y)) onAway();
      },
      onPointerCancel: () => {
        start.current = null;
        setD(null);
      },
      // A swipe is not a tap.
      onClickCapture: (e: MouseEvent) => {
        if (moved.current) {
          e.stopPropagation();
          e.preventDefault();
          moved.current = false;
        }
      },
    },
  };
}

const MORPH_MS = 480;

/** The view drawn: the island's own, or its slim one while it shares the row. */
function viewOf(spec: IslandSpec, slim: boolean): IslandSpec {
  return slim && spec.slim ? { ...spec, ...spec.slim, key: `${spec.key}:slim` } : spec;
}

function Pill({ e, s, morph, from, calm, bottom }: { e: IslandEntry; s: IslandSpec; morph: boolean; from: number; calm: boolean; bottom: boolean }) {
  const swipe = useSwipe(() => dismissIsland(e), bottom);
  const el = useRef<HTMLDivElement>(null);
  // A new view: the width slides from the old view's to this one's.
  useLayoutEffect(() => {
    const node = el.current;
    if (!node || calm || !from || typeof node.animate !== "function") return;
    const to = node.offsetWidth;
    if (Math.abs(to - from) < 3) return;
    node.animate([{ width: `${from}px`, overflow: "hidden" }, { width: `${to}px`, overflow: "hidden" }], {
      duration: MORPH_MS,
      easing: "cubic-bezier(0.22, 1.2, 0.36, 1)",
    });
  }, []);
  const text = s.title || s.subtitle;
  // Only a picture (no text, clock or button): a round pill with the picture in its middle; its time left runs as a
  // ring around the picture, its count sits on it.
  const solo = !s.Custom && !text && s.timer === undefined && !s.actions?.length && !!s.leading && !("meters" in s.leading);
  const cls = [
    "hisl",
    solo ? "solo" : "",
    s.size === "wide" ? "wide" : "",
    s.tone ? `tone-${s.tone}` : "",
    s.blur ? "blurred" : "",
    morph ? "morph" : "",
    s.Custom ? "custom" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      ref={el}
      class={cls}
      role={s.priority === "call" || s.priority === "alert" ? "alert" : "status"}
      style={{ ...(e.color ? { "--isl-tint": e.color } : null), ...swipe.style }}
      {...swipe.handlers}
    >
      {s.tone === "ring" && <span class="hisl-glow" aria-hidden="true" />}
      {s.backdrop && <span class="hisl-backdrop" style={{ backgroundImage: `url(${JSON.stringify(s.backdrop)})` }} aria-hidden="true" />}
      {s.Custom ? (
        <Guard id={e.source}>
          <s.Custom open={e.open} />
        </Guard>
      ) : (
        <>
          <button class="hisl-main" onClick={e.open} aria-label={s.title ?? tr("Open", "Ouvrir")}>
            {s.leading && <Leading l={s.leading} />}
            {s.tone === "join" && <span class="hisl-burst" aria-hidden="true" />}
            {text && (
              <span class="hisl-text">
                {s.title && (
                  <strong>
                    {s.title}
                    {!!s.badge && s.badge > 1 && <span class="hisl-badge">{s.badge}</span>}
                  </strong>
                )}
                {s.subtitle && (
                  <small>
                    {s.live && <i class="hisl-live" />}
                    {s.subtitle}
                  </small>
                )}
              </span>
            )}
            {s.timer !== undefined && <Clock since={s.timer} short={s.timerShort} />}
            {solo && !!s.badge && s.badge > 1 && <span class="hisl-badge pin">{s.badge}</span>}
          </button>
          {s.actions?.map((a) => (
            <ActionButton key={a.id} a={a} />
          ))}
        </>
      )}
      {!!s.progress && solo && <span key={s.key} class="hisl-timering" style={{ animationDuration: `${s.progress}ms` }} aria-hidden="true" />}
      {!!s.progress && !solo && (
        <span class="hisl-rail" aria-hidden="true">
          <span key={s.key} class="hisl-progress" style={{ animationDuration: `${s.progress}ms` }} />
        </span>
      )}
    </div>
  );
}

/** One Edge's place in the host: its pill, morphing (and sliding to its new width) when its key changes. */
function Slot({ e, slot, bottom, calm, slim }: { e: IslandEntry; slot: string; bottom: boolean; calm: boolean; slim: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const last = useRef<string | null>(null);
  const morph = useRef(false);
  const from = useRef(0);
  /** The pill's width on screen after the last render. */
  const shown = useRef(0);
  const s = viewOf(e.spec, slim);
  // A notification taking its Edge's place comes from another source (an add-on): a new view all the same.
  const view = `${e.source}:${s.key}`;
  if (view !== last.current) {
    morph.current = last.current !== null;
    from.current = morph.current ? shown.current : 0;
    last.current = view;
  }
  useLayoutEffect(() => {
    shown.current = (box.current?.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0;
  });
  return (
    <div ref={box} class="hisl-slot" data-isl={slot}>
      <Pill key={view} e={e} s={s} morph={morph.current} from={from.current} calm={calm} bottom={bottom} />
    </div>
  );
}

/**
 * Every island's whole and slim views, drawn out of sight to know their widths (fit.ts decides from them). Not
 * touchable, hidden from screen readers, skipped by the placement.
 */
function Measure({ items, onSizes }: { items: IslandEntry[]; onSizes(sizes: Record<string, { full: number; slim: number }>, h: number): void }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const out: Record<string, { full: number; slim: number }> = {};
    let h = 0;
    for (const d of box.current?.children ?? []) {
      const el = d as HTMLElement;
      const pill = el.firstElementChild as HTMLElement | null;
      const w = pill?.offsetWidth ?? 0;
      h ||= pill?.offsetHeight ?? 0;
      const id = el.dataset.m!;
      const o = (out[id] ??= { full: 0, slim: 0 });
      if (el.dataset.v === "slim") o.slim = w;
      else o.full = w;
    }
    for (const o of Object.values(out)) if (!o.slim) o.slim = o.full;
    onSizes(out, h);
  });
  return (
    <div ref={box} class="hisl-measure" data-isl-measure aria-hidden="true" inert>
      {items.flatMap((e) => [
        <div key={`${e.source}:full`} data-m={e.source} data-v="full">
          <Pill e={e} s={e.spec} morph={false} from={0} calm bottom={false} />
        </div>,
        e.spec.slim ? (
          <div key={`${e.source}:slim`} data-m={e.source} data-v="slim">
            <Pill e={e} s={viewOf(e.spec, true)} morph={false} from={0} calm bottom={false} />
          </div>
        ) : null,
      ])}
    </div>
  );
}

/** Dots whose island changed since they became a dot: they glow until shown whole again. */
function useFreshDots(dots: IslandEntry[]) {
  const seen = useRef(new Map<string, string>());
  const map = seen.current;
  for (const id of [...map.keys()]) if (!dots.some((d) => d.source === id)) map.delete(id);
  const fresh = new Set<string>();
  for (const d of dots) {
    const k = map.get(d.source);
    if (k === undefined) map.set(d.source, d.spec.key);
    else if (k !== d.spec.key) fresh.add(d.source);
  }
  return fresh;
}

const EXIT_MS = 380;

/** Pills that just left, kept as shrinking ghosts of their size for EXIT_MS. */
function useGhosts(ids: string[], host: { current: HTMLElement | null }) {
  const sizes = useRef(new Map<string, { w: number; h: number }>());
  const [ghosts, setGhosts] = useState<{ id: string; w: number; h: number }[]>([]);
  useLayoutEffect(() => {
    const gone = [...sizes.current.keys()].filter((id) => !ids.includes(id));
    if (gone.length) setGhosts((g) => [...g.filter((x) => !ids.includes(x.id)), ...gone.map((id) => ({ id, ...sizes.current.get(id)! }))]);
    else if (ghosts.some((g) => ids.includes(g.id))) setGhosts((g) => g.filter((x) => !ids.includes(x.id)));
    sizes.current = new Map();
    for (const id of ids) {
      const el = host.current?.querySelector<HTMLElement>(`[data-isl="${CSS.escape(id)}"] > .hisl`);
      if (el) sizes.current.set(id, { w: el.offsetWidth, h: el.offsetHeight });
    }
  });
  useEffect(() => {
    if (!ghosts.length) return;
    const t = setTimeout(() => setGhosts([]), EXIT_MS);
    return () => clearTimeout(t);
  }, [ghosts]);
  return ghosts;
}

/** Room kept on each side of the bar, in pixels. */
const SIDE = 12;

/**
 * The islands at the top (or bottom) of the screen, all in one bar that grows and shrinks as they come and go
 * (Raidtech Edge Hub 0.16.8+): as many as fit whole, the least important going compact, then "+N" (fit.ts), from the
 * widest to the narrowest. `legacy`: the Edges available now; those that still draw their own pill (an `Island`
 * component, no `useIsland`) are shown after the bar.
 */
export function IslandHost({ active, legacy, addons, go }: { active: string; legacy: WidgetModule[]; addons: AddonRegistration[]; go(id: string): void }) {
  const { entries, settings } = useIslandStore();
  const lite = useLite();
  const host = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [front, setFront] = useState<string>();
  const [sizes, setSizes] = useState<{ w: Record<string, { full: number; slim: number }>; h: number }>({ w: {}, h: 52 });
  const [room, setRoom] = useState(0);
  const [gap, setGap] = useState(Infinity);
  const items = islandsFor(entries, settings, active);
  // The last placement: what is on screen moves only for a clear reason (fit.ts).
  const lastFit = useRef<FitResult>();
  // An island not measured yet waits (a moment) rather than being placed at a width of 0 and moved again.
  const fitItems = items
    .filter(({ e }) => sizes.w[e.source])
    .map(({ e }) => ({ id: e.source, rank: islandRank(e, front), full: sizes.w[e.source]!.full, slim: sizes.w[e.source]!.slim }));
  // The "+N" chip: as tall as a pill, 38 px dots 6 px apart.
  const dotsWidth = (n: number) => (n ? sizes.h + 44 * (n - 1) : 0);
  const widthOf = (f: FitResult) =>
    f.shown.reduce((a, s) => {
      const i = fitItems.find((x) => x.id === s.id)!;
      return a + (s.state === "slim" ? i.slim : i.full);
    }, 0) + dotsWidth(f.dots.length);
  // Fitted to the widest free gap of the view; when even compact it cannot go there, to the screen (and the
  // placement hides it until there is room) rather than crushed into "+N" for nothing.
  const room0 = room || Infinity;
  const inGap = gap < room0 ? fitIslands(fitItems, gap, dotsWidth, lastFit.current) : null;
  const fit = inGap && widthOf(inGap) <= gap ? inGap : fitIslands(fitItems, room0, dotsWidth, lastFit.current);
  const barEnd = widthOf(fit);
  useLayoutEffect(() => {
    lastFit.current = fit;
  });
  const byId = new Map(items.map((i) => [i.e.source, i]));
  const shown = fit.shown.flatMap((f) => (byId.has(f.id) ? [{ ...byId.get(f.id)!, slim: f.state === "slim" }] : []));
  const dots = fit.dots.flatMap((id) => byId.get(id)?.e ?? []);
  const bottom = settings.position === "bottom";
  const calm = lite || !settings.animations;
  const fresh = useFreshDots(dots);
  const ghosts = useGhosts(
    shown.map((x) => x.slot),
    host,
  );
  // The dot tapped goes back in line once it is gone.
  useEffect(() => {
    if (front && !entries.some((e) => e.source === front)) setFront(undefined);
  });
  // The room the bar may take: the host's width (the screen beside the dock).
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const measure = () => setRoom(Math.max(0, el.clientWidth - 2 * SIDE));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // The bar's width slides to the new one; a slide cut short goes on from where it is (not from its old end).
  const barTarget = useRef(0);
  const barSlide = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) {
      barTarget.current = 0;
      return;
    }
    // Where it ends: its islands' measured widths (fit.ts's), not their boxes now, which may be morphing.
    const cs = getComputedStyle(el);
    const to =
      barEnd +
      parseFloat(cs.paddingLeft) +
      parseFloat(cs.paddingRight) +
      parseFloat(cs.borderLeftWidth) +
      parseFloat(cs.borderRightWidth);
    // For the placement (dodge.ts): where the slide ends.
    el.dataset.w = String(Math.round(to));
    const was = barTarget.current;
    if (Math.abs(to - was) < 3) return;
    barTarget.current = to;
    const sliding = barSlide.current?.playState === "running";
    const from = sliding ? el.offsetWidth : was;
    barSlide.current?.cancel();
    barSlide.current = null;
    if (calm || !from || typeof el.animate !== "function") return;
    barSlide.current = el.animate([{ width: `${from}px`, overflow: "hidden" }, { width: `${to}px`, overflow: "hidden" }], {
      duration: MORPH_MS,
      // No overshoot: the bar's edge glides, the islands inside give the bounce.
      easing: sliding ? "cubic-bezier(0.25, 0.8, 0.35, 1)" : "cubic-bezier(0.22, 1, 0.36, 1)",
    });
  });
  // The widest gap between the view's buttons and text: the bar compacts to fit in it rather than hiding.
  useIslandDodge(host, settings.avoid, active, (w) => setGap((g) => (Math.abs(g - w) < 2 ? g : w)));
  const onSizes = (w: Record<string, { full: number; slim: number }>, h: number) => {
    // No island to measure gives no height: keep the last one (else every render would set it again).
    h ||= sizes.h;
    const same =
      h === sizes.h &&
      Object.keys(w).length === Object.keys(sizes.w).length &&
      Object.entries(w).every(([k, v]) => sizes.w[k] && Math.abs(sizes.w[k].full - v.full) < 2 && Math.abs(sizes.w[k].slim - v.slim) < 2);
    if (!same) setSizes({ w, h });
  };
  const any = shown.length > 0 || dots.length > 0;

  return (
    <div ref={host} class={`hisl-host${bottom ? " bottom" : ""}${calm ? " calm" : ""}`}>
      <Measure items={items.map((i) => i.e)} onSizes={onSizes} />
      {any && (
        <div ref={bar} class="hisl-bar">
          {shown.map((x) => (
            <Slot key={x.slot} e={x.e} slot={x.slot} bottom={bottom} calm={calm} slim={x.slim} />
          ))}
          {!calm &&
            ghosts.map((g) => (
              <div key={`ghost-${g.id}`} class="hisl-slot">
                <div class="hisl ghost" style={{ width: `${g.w}px`, height: `${g.h}px` }} aria-hidden="true" />
              </div>
            ))}
          {dots.length > 0 && (
            <div class="hisl-dots">
              {dots.map((e) => (
                <button
                  key={e.source}
                  class={`hisl-dot${fresh.has(e.source) ? " fresh" : ""}`}
                  style={e.color ? { "--isl-tint": e.color } : undefined}
                  onClick={() => setFront(e.source)}
                  aria-label={e.spec.title ?? e.name}
                >
                  <LeadingDot l={e.spec.leading} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {legacy.map((m) =>
        settings.enabled && m.Island && !m.useIsland && m.id !== active && !settings.muted.includes(m.id) ? (
          <div key={`legacy-${m.id}`} class="hisl-legacy">
            <Guard id={m.id}>
              <m.Island onOpen={() => go(m.id)} />
            </Guard>
          </div>
        ) : null,
      )}
      {/* Old-style add-on islands whose parent describes its own island (so no longer draws its add-ons'). */}
      {addons.map((a) => {
        const parent = legacy.find((m) => m.id === a.parent);
        return settings.enabled && a.Island && !a.useIsland && parent?.useIsland && parent.id !== active && !settings.muted.includes(a.id) ? (
          <div key={`legacy-${a.id}`} class="hisl-legacy">
            <Guard id={a.id}>
              <a.Island
                onOpen={() => {
                  requestAddonTab(a.parent, a.id);
                  go(a.parent);
                }}
              />
            </Guard>
          </div>
        ) : null;
      })}
    </div>
  );
}
