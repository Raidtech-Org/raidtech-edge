/**
 * The Edges app: every Edge in one place, as big app icons that fill the screen (one Edge alone is shown very
 * large). The installed ones come first (favorites first, in the user's order), then those the Store offers:
 * a tap installs them. Under each icon, its line of live state (Discord: the server's icon and who is in voice).
 * Long press: rearrange mode, like the Applications page (drag to sort, ★ favorite, ⋯ actions: pin to the dock,
 * update, see in the Store, uninstall).
 */
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "preact/hooks";
import { DOCK_SLOTS, STORE_ID, type CatalogItem, type StoreJob, type StoreState } from "@raidtech/protocol";
import { HUB_HTTP, hub } from "../../hub.ts";
import { tr } from "../../i18n.ts";
import { ArrangeIcon, CheckIcon, CloseIcon, DownloadIcon, GridIcon, MoreIcon, PinIcon, StarIcon, StoreIcon, TrashIcon } from "../../icons.tsx";
import { localText, useStoreState } from "../../packages.ts";
import { AlertDot } from "../../shell/AlertDot.tsx";
import { useNav } from "../../shell/nav.ts";
import { dockLayout, saveDockLayout, useModules, withPinned } from "../registry.ts";
import type { GlancePerson, ModuleAlert, ModuleGlance, WidgetModule } from "../types.ts";
import "./edges.css";

/** Hold an icon this long to rearrange. */
const LONG_PRESS_MS = 500;

const glanceText = (g: ModuleGlance) => (typeof g === "string" ? g : g?.text) || "";
const glanceLive = (g: ModuleGlance) => typeof g === "object" && !!g?.live;

/* ---------- dock alert: an Edge that is not in the dock still shows its alert on the Edges button ---------- */

const alerts = new Map<string, boolean>();
const alertListeners = new Set<() => void>();

/** Mounted by the shell for each Edge not pinned to the dock: reports its alert to the Edges button. */
export function EdgeAlertProbe({ id, use }: { id: string; use: () => ModuleAlert }) {
  const on = !!use();
  useEffect(() => {
    if (alerts.get(id) === on) return;
    alerts.set(id, on);
    alertListeners.forEach((fn) => fn());
  }, [id, on]);
  useEffect(
    () => () => {
      alerts.delete(id);
      alertListeners.forEach((fn) => fn());
    },
    [id],
  );
  return null;
}

/** Edges dock button: a red dot when an Edge outside the dock asks for attention, or an Edge has an update. */
export function useEdgesAlert(): ModuleAlert {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const fn = () => bump(undefined);
    alertListeners.add(fn);
    return () => void alertListeners.delete(fn);
  }, []);
  const store = useStoreState();
  const installed = new Set(store.packages.map((p) => p.id));
  return [...alerts.values()].some(Boolean) || !!store.catalog?.modules.some((m) => m.update && installed.has(m.id));
}

/* ---------- actions ---------- */

function storeAct(action: "install" | "uninstall", id: string, toast: (t: string, k?: "info" | "error") => void) {
  return hub.request<StoreState | null>(STORE_ID, action, { id }, 20_000).catch((e: Error) => {
    toast(e.message, "error");
    return null;
  });
}

function setPinned(id: string, on: boolean, toast: (t: string, k?: "info" | "error") => void) {
  const next = withPinned(dockLayout(), id, on);
  if (!next) return toast(tr(`The dock is full (${DOCK_SLOTS} apps): remove one first.`, `Le dock est plein (${DOCK_SLOTS} apps) : retires-en une d'abord.`), "error");
  saveDockLayout(next).catch((e: Error) => toast(e.message, "error"));
}

/* ---------- order and favorites (saved with the dock layout, shared by every screen) ---------- */

interface Slot {
  id: string;
  favorite: boolean;
}

/** The installed Edges in the user's order, favorites first. */
function arrange(ids: string[], order: string[] = [], favorites: string[] = []): Slot[] {
  const rank = (id: string) => {
    const i = order.indexOf(id);
    return i < 0 ? order.length + ids.indexOf(id) : i;
  };
  const list = [...ids].sort((a, b) => rank(a) - rank(b)).map((id) => ({ id, favorite: favorites.includes(id) }));
  return favoritesFirst(list);
}

const favoritesFirst = (list: Slot[]) => [...list.filter((s) => s.favorite), ...list.filter((s) => !s.favorite)];

/**
 * The two Edges at `from` and `to` swap places (the others do not move); each takes the other's group
 * (favorites or not), so the favorites stay first.
 */
function swapAt(list: Slot[], from: number, to: number): Slot[] {
  const a = list[from];
  const b = list[to];
  if (!a || !b || from === to) return list;
  const next = [...list];
  next[from] = { ...b, favorite: a.favorite };
  next[to] = { ...a, favorite: b.favorite };
  return next;
}

const orderKey = (list: Slot[]) => list.map((s) => `${s.id}${s.favorite ? "*" : ""}`).join(",");

function saveArrangement(list: Slot[], toast: (t: string, k?: "info" | "error") => void) {
  saveDockLayout({ ...dockLayout(), edges: list.map((s) => s.id), favorites: list.filter((s) => s.favorite).map((s) => s.id) }).catch((e: Error) =>
    toast(e.message, "error"),
  );
}

/* ---------- size: the biggest icons that fit ---------- */

interface Fit {
  /** Icon side (px). */
  size: number;
  /** Width given to each Edge (px). */
  cell: number;
}

/** Tries every number of rows and keeps the one with the biggest icons; one Edge alone gets ~60 % of the height. */
function fitIcons(n: number, w: number, h: number): Fit {
  if (!n || !w || !h) return { size: 0, cell: 0 };
  const max = Math.min(440, h * 0.56);
  let best = { size: 0, cols: 1 };
  for (let rows = 1; rows <= n; rows++) {
    const cols = Math.ceil(n / rows);
    // Height of an Edge: icon + name + line of state + gaps, about 1.62 icons; plus room at the top
    // for the rearrange keys that stick out of the first row (0.12 icon above and below, see .edges-grid).
    const size = Math.min((w / cols) * 0.62, h / (rows * 1.62 + 0.24), max);
    if (size > best.size) best = { size, cols };
  }
  const size = Math.max(Math.floor(best.size), 72);
  // Each Edge gets its column's full width: the rows stay balanced (9 Edges: 5 + 4).
  // (a pixel less: the grid's real width can be a fraction under its rounded clientWidth)
  return { size, cell: Math.floor(w / best.cols) - 1 };
}

/* ---------- tiles ---------- */

/** Calls the tile's hook only when the module has one: stable per module (tiles are keyed by id). */
function useGlance(m: WidgetModule): ModuleGlance {
  return m.useGlance ? m.useGlance() : null;
}

const tint = (color?: string) => (color ? { "--tile": color } : undefined);

/** At most this many circles of faces ("+N" included), as on the Edge Island. */
const MAX_FACES = 4;

/**
 * Who is there, in a pill like the Edge Island: the server's icon, the channel's name, then a few faces
 * (green ring on whoever speaks) and "+N" for the others. Fewer faces when the pill is narrow.
 */
function People({ image, label, people, size, width }: { image?: string; label?: string; people: GlancePerson[]; size: number; width: number }) {
  const h = Math.round(Math.max(22, size * 0.17));
  const step = h * 0.72;
  const pad = h * 0.18;
  // What the faces may use: the pill's width, minus the server's icon and a minimum for the name.
  const room = width - pad * 2 - (image ? h + pad : 0) - (label ? h * 2.4 + pad : 0);
  const fit = Math.min(MAX_FACES, Math.max(1, Math.floor((room - h) / step) + 1));
  const shown = people.length > fit ? people.slice(0, fit - 1) : people;
  const more = people.length - shown.length;
  return (
    <span class="edge-voice" style={{ "--h": `${h}px`, maxWidth: `${Math.floor(width)}px` }}>
      {image && <img class="edge-voice-server" src={image} alt="" draggable={false} />}
      {label && <span class="edge-voice-label">{label}</span>}
      <span class="edge-voice-faces">
        {shown.map((p, i) => (
          <span key={i} class={`edge-face${p.speaking ? " speaking" : ""}`} title={p.name}>
            {p.avatar ? <img src={p.avatar} alt="" draggable={false} /> : p.name.slice(0, 1).toUpperCase()}
          </span>
        ))}
        {more > 0 && <span class="edge-face more">+{more}</span>}
      </span>
    </span>
  );
}

interface TileProps {
  m: WidgetModule;
  fit: Fit;
  favorite: boolean;
  editing: boolean;
  placeholder: boolean;
  update?: CatalogItem;
  job?: StoreJob;
  onPointerDown(e: PointerEvent): void;
  onClick(): void;
  onFavorite(): void;
  onMenu(): void;
}

function EdgeTile(p: TileProps) {
  const { m, fit } = p;
  const glance = useGlance(m);
  const live = glanceLive(glance);

  const busy = p.job && p.job.phase !== "error";
  const pct = Math.round((p.job?.progress ?? 0) * 100);
  const g = typeof glance === "object" ? glance : null;
  let line = glanceText(glance);
  let lineClass = live ? "live" : "";
  if (busy) {
    line = p.job!.phase === "downloading" ? tr(`Updating… ${pct} %`, `Mise à jour… ${pct} %`) : tr("Installing…", "Installation…");
    lineClass = "";
  } else if (!line && p.update) {
    line = tr("Update available", "Mise à jour disponible");
    lineClass = "update";
  }

  return (
    <div
      data-id={m.id}
      role="button"
      tabIndex={0}
      class={`edge${p.placeholder ? " placeholder" : ""}`}
      style={{ ...tint(m.color), width: `${fit.cell}px` }}
      onPointerDown={p.onPointerDown}
      onContextMenu={(e) => e.preventDefault()}
      onClick={p.onClick}
      onKeyDown={(e) => e.key === "Enter" && p.onClick()}
    >
      {/* The icon wiggles in rearrange mode; the keys float over it, still. */}
      <span class="edge-art">
        <span class="edge-icon">
          {m.art ? <m.art /> : <m.icon />}
          {busy && <span class="edge-ring" style={{ "--p": p.job!.phase === "downloading" ? pct : 100 }} />}
          {!p.editing && p.favorite && (
            <span class="edge-marks">
              <StarIcon filled />
            </span>
          )}
        </span>
        {!p.editing && m.useAlert && <AlertDot use={m.useAlert} />}
        {p.editing && (
          <>
            <button
              class={`edge-key fav${p.favorite ? " on" : ""}`}
              aria-label={p.favorite ? tr("Remove from favorites", "Retirer des favoris") : tr("Add to favorites", "Ajouter aux favoris")}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                p.onFavorite();
              }}
            >
              <StarIcon filled={p.favorite} />
            </button>
            <button
              class="edge-key more"
              aria-label={tr(`${m.name}: more`, `${m.name} : plus d'options`)}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                p.onMenu();
              }}
            >
              <MoreIcon />
            </button>
          </>
        )}
      </span>
      <span class="edge-name">{m.name}</span>
      {p.editing ? (
        // Rearranging: no live state under the icons (the line keeps its room, nothing moves).
        <span class="edge-line" />
      ) : !busy && g?.people?.length ? (
        <People image={g.image} label={g.label} people={g.people} size={fit.size} width={Math.min(fit.cell - 8, fit.size * 1.7)} />
      ) : (
        <span class={`edge-line ${lineClass}`}>{line}</span>
      )}
    </div>
  );
}

function CatalogIcon({ src }: { src?: string }) {
  const [broken, setBroken] = useState(false);
  return src && !broken ? <img class="pkg-icon" src={`${HUB_HTTP}${src}`} alt="" draggable={false} onError={() => setBroken(true)} /> : <GridIcon />;
}

/** An Edge of the Store that is not installed: a tap installs it. */
function StoreTile({ c, fit, job }: { c: CatalogItem; fit: Fit; job?: StoreJob }) {
  const { toast } = useNav();
  const busy = job && job.phase !== "error";
  const pct = Math.round((job?.progress ?? 0) * 100);
  const line = busy ? tr("Installing…", "Installation…") : c.compatible ? tr("Tap to install", "Touche pour installer") : c.reason;
  return (
    <button
      class={`edge store${busy ? " busy" : ""}`}
      style={{ width: `${fit.cell}px` }}
      disabled={!c.compatible || !!busy}
      onClick={() => void storeAct("install", c.id, toast)}
    >
      <span class="edge-icon">
        <CatalogIcon src={c.icon} />
        {busy && <span class="edge-ring" style={{ "--p": job.phase === "downloading" ? pct : 100 }} />}
      </span>
      <span class="edge-name">{localText(c.name) || c.id}</span>
      <span class="edge-line">{line}</span>
    </button>
  );
}

/* ---------- actions sheet ---------- */

function ActionSheet({ m, pinned, update, onClose }: { m: WidgetModule; pinned: boolean; update?: CatalogItem; onClose(): void }) {
  const { go, toast } = useNav();
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  const done = (fn: () => void) => () => {
    fn();
    onClose();
  };

  return (
    <div class="edge-sheet-backdrop" onClick={onClose}>
      <div class="edge-sheet" role="dialog" aria-label={m.name} onClick={(e) => e.stopPropagation()}>
        <div class="edge-sheet-head" style={tint(m.color)}>
          <span class="edge-sheet-icon">
            {m.art ? <m.art /> : <m.icon />}
          </span>
          <strong>{m.name}</strong>
          <button class="edge-sheet-close" onClick={onClose} aria-label={tr("Close", "Fermer")}>
            <CloseIcon />
          </button>
        </div>
        <button class="edge-sheet-btn" onClick={done(() => go(m.id))}>
          <GridIcon />
          {tr("Open", "Ouvrir")}
        </button>
        <button class="edge-sheet-btn" onClick={done(() => setPinned(m.id, !pinned, toast))}>
          <PinIcon filled={pinned} />
          {pinned ? tr("Remove from the dock", "Retirer du dock") : tr("Pin to the dock", "Épingler au dock")}
        </button>
        {update && (
          <button class="edge-sheet-btn accent" onClick={done(() => void storeAct("install", m.id, toast))}>
            <DownloadIcon />
            {tr(`Update to ${update.version}`, `Mettre à jour vers ${update.version}`)}
          </button>
        )}
        <button class="edge-sheet-btn" onClick={done(() => go(STORE_ID))}>
          <StoreIcon />
          {tr("See in the Store", "Voir dans le Store")}
        </button>
        <button
          class={`edge-sheet-btn danger${armed ? " armed" : ""}`}
          onClick={() => (armed ? done(() => void storeAct("uninstall", m.id, toast))() : setArmed(true))}
        >
          <TrashIcon />
          {armed ? tr("Tap again to uninstall", "Touche encore pour désinstaller") : tr("Uninstall", "Désinstaller")}
        </button>
      </div>
    </div>
  );
}

/* ---------- the app ---------- */

interface Press {
  id: string;
  pointerId: number;
  x0: number;
  y0: number;
  x: number;
  y: number;
  /** Finger position inside the tile, so the tile does not jump under it. */
  offX: number;
  offY: number;
  dragging: boolean;
  /** The long press fired (rearrange mode on, drag about to start). */
  held?: boolean;
  /** The finger moved before the long press: it scrolls the view. */
  scrolling?: boolean;
  lastOver?: string;
  startOrder: string;
  /** The order when the drag started: each swap is made from it, so moving on only swaps two Edges. */
  startList?: Slot[];
  timer?: number;
}

interface Ghost {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export function EdgesView() {
  const { edges, pinned, layout } = useModules();
  const store = useStoreState();
  const { go, toast } = useNav();
  const [menu, setMenu] = useState<string>();
  const [editing, setEditing] = useState(false);
  /** The order while a tile is dragged (the saved one otherwise). */
  const [dragOrder, setDragOrder] = useState<Slot[] | null>(null);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  /** A click that ends a long press or a drag must not open the Edge. */
  const swallowClick = useRef(false);

  // The grid's size decides the icons' size.
  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const catalog = store.catalog?.modules ?? [];
  const jobs = new Map((store.jobs ?? []).map((j) => [j.id, j]));
  const installedIds = new Set(edges.map((m) => m.id));
  const updates = new Map(catalog.filter((c) => c.update && installedIds.has(c.id)).map((c) => [c.id, c]));
  const available = catalog.filter((c) => !c.installed && !installedIds.has(c.id));
  const broken = store.packages.filter((p) => p.error);
  const pendingUpdates = [...updates.keys()].filter((id) => !jobs.has(id) || jobs.get(id)?.phase === "error");
  const byId = new Map(edges.map((m) => [m.id, m]));

  const saved = arrange(
    edges.map((m) => m.id),
    layout.edges,
    layout.favorites,
  );
  const order = dragOrder ?? saved;
  const orderRef = useRef(order);
  orderRef.current = order;
  const editingRef = useRef(editing);
  editingRef.current = editing;

  const shownCount = order.length + broken.length + available.length;
  const fit = fitIcons(shownCount, box.w, box.h);

  const toggleFavorite = (id: string) => {
    const next = favoritesFirst(orderRef.current.map((s) => (s.id === id ? { ...s, favorite: !s.favorite } : s)));
    saveArrangement(next, toast);
  };

  const updateAll = async () => {
    for (const id of pendingUpdates) await storeAct("install", id, toast);
  };

  // ---- drag to rearrange (as on the Applications page: pointer events, followed on window) ----

  /** The ghost is placed in the app (its container query makes it the box of fixed elements too). */
  const origin = () => {
    const r = rootRef.current?.getBoundingClientRect();
    return { x: r?.left ?? 0, y: r?.top ?? 0 };
  };

  const tileEl = (id: string) => gridRef.current?.querySelector<HTMLElement>(`.edge[data-id="${CSS.escape(id)}"]`) ?? null;

  const startDrag = (p: Press, x: number, y: number) => {
    const el = tileEl(p.id);
    if (!el) return;
    const r = el.getBoundingClientRect();
    p.offX = Math.min(Math.max(x - r.left, 0), r.width);
    p.offY = Math.min(Math.max(y - r.top, 0), r.height);
    p.dragging = true;
    p.lastOver = undefined;
    p.startList = orderRef.current;
    setDragOrder(orderRef.current);
    setGhost({ id: p.id, x: x - p.offX - origin().x, y: y - p.offY - origin().y, w: r.width, h: r.height });
  };

  /** The tile under the finger (its middle part only, so edges do not flicker). */
  const under = (dragId: string, x: number, y: number): string => {
    const tiles = [...(gridRef.current?.querySelectorAll<HTMLElement>(".edge[data-id]") ?? [])];
    const inside = (el: Element, margin: number) => {
      const r = el.getBoundingClientRect();
      return x >= r.left + r.width * margin && x <= r.right - r.width * margin && y >= r.top + r.height * margin && y <= r.bottom - r.height * margin;
    };
    const self = tiles.find((el) => el.dataset.id === dragId);
    if (self && inside(self, 0)) return dragId;
    return tiles.find((el) => el.dataset.id !== dragId && inside(el, 0.15))?.dataset.id ?? "";
  };

  const onPointerDown = (e: PointerEvent, id: string) => {
    if (e.button > 0 || press.current) return;
    swallowClick.current = false;
    const p: Press = { id, pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, offX: 0, offY: 0, dragging: false, startOrder: orderKey(orderRef.current) };
    press.current = p;
    const grid = gridRef.current;
    const scroll0 = grid?.scrollTop ?? 0;

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== p.pointerId) return;
      p.x = ev.clientX;
      p.y = ev.clientY;
      if (p.scrolling) {
        if (grid) grid.scrollTop = scroll0 - (ev.clientY - p.y0);
        return;
      }
      if (!p.dragging) {
        const dist = Math.hypot(ev.clientX - p.x0, ev.clientY - p.y0);
        if (p.held) return;
        if (!editingRef.current) {
          if (dist > 10) {
            clearTimeout(p.timer);
            p.scrolling = true;
            swallowClick.current = true;
          }
          return;
        }
        if (dist >= 6) startDrag(p, ev.clientX, ev.clientY);
        return;
      }
      const g = ghostRef.current;
      if (g) {
        g.style.left = `${ev.clientX - p.offX - origin().x}px`;
        g.style.top = `${ev.clientY - p.offY - origin().y}px`;
      }
      const target = under(p.id, ev.clientX, ev.clientY);
      if (target === p.lastOver) return;
      const first = p.lastOver === undefined;
      p.lastOver = target;
      if (first || !target || !p.startList) return;
      // The slot under the finger, swapped with the dragged Edge's starting slot (back over its own
      // starting slot: everything is back in place).
      const slot = orderRef.current.findIndex((s) => s.id === target);
      const from = p.startList.findIndex((s) => s.id === p.id);
      if (slot >= 0 && from >= 0) setDragOrder(swapAt(p.startList, from, slot));
    };
    const up = (ev: PointerEvent) => ev.pointerId === p.pointerId && finish(ev.type === "pointerup");
    const finish = (dropped: boolean) => {
      clearTimeout(p.timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      try {
        gridRef.current?.releasePointerCapture(p.pointerId);
      } catch {
        /* not captured */
      }
      if (press.current === p) press.current = null;
      if (!p.dragging) return;
      swallowClick.current = dropped;
      setGhost(null);
      const list = orderRef.current;
      if (orderKey(list) !== p.startOrder) saveArrangement(list, toast);
      setDragOrder(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);

    const capture = () => {
      try {
        gridRef.current?.setPointerCapture(p.pointerId);
      } catch {
        /* pointer already gone */
      }
    };
    if (editingRef.current) capture();
    else
      p.timer = window.setTimeout(() => {
        if (press.current !== p) return;
        p.held = true;
        swallowClick.current = true;
        capture();
        setEditing(true);
        window.setTimeout(() => press.current === p && startDrag(p, p.x, p.y), 30);
      }, LONG_PRESS_MS);
  };

  // Once a tile is held, the view must not scroll under the finger (decided by Chromium when the touch starts).
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const block = (ev: TouchEvent) => {
      const p = press.current;
      if (p && (p.held || p.dragging || editingRef.current) && ev.cancelable) ev.preventDefault();
    };
    grid.addEventListener("touchmove", block, { passive: false });
    return () => grid.removeEventListener("touchmove", block);
  }, []);

  const onClick = (id: string) => {
    if (swallowClick.current) {
      swallowClick.current = false;
      return;
    }
    if (!editing) go(id);
  };

  // An Edge that changes place glides from its old place to the new one (FLIP), with a little spring.
  // Not when the icons change size (another count of Edges, a resize): everything would fly.
  const places = useRef<{ size: number; at: Map<string, DOMRect> }>({ size: 0, at: new Map() });
  const orderNow = orderKey(order);
  useLayoutEffect(() => {
    const tiles = [...(gridRef.current?.querySelectorAll<HTMLElement>(".edge[data-id]") ?? [])];
    const at = new Map(tiles.map((el) => [el.dataset.id!, el.getBoundingClientRect()]));
    const prev = places.current;
    if (prev.size === fit.size) {
      for (const el of tiles) {
        const was = prev.at.get(el.dataset.id!);
        const now = at.get(el.dataset.id!)!;
        if (!was) continue;
        const dx = was.left - now.left;
        const dy = was.top - now.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
          duration: 340,
          easing: "cubic-bezier(0.3, 1.35, 0.5, 1)",
        });
      }
    }
    places.current = { size: fit.size, at };
  }, [orderNow, fit.size]);

  const menuModule = menu ? byId.get(menu) : undefined;
  const ghostModule = ghost ? byId.get(ghost.id) : undefined;

  return (
    <div class={`edges${editing ? " editing" : ""}`} ref={rootRef} style={{ "--s": `${fit.size}px` }}>
      <div class="edges-bar">
        {editing && <span class="edges-hint">{tr("Drag to rearrange · ★ favorite · ⋯ more", "Glisse pour réorganiser · ★ favori · ⋯ plus")}</span>}
        {!editing && pendingUpdates.length > 0 && (
          <button class="launcher-btn primary" onClick={() => void updateAll()}>
            <DownloadIcon />
            <span>
              {pendingUpdates.length === 1 ? tr("Update", "Mettre à jour") : tr(`Update all (${pendingUpdates.length})`, `Tout mettre à jour (${pendingUpdates.length})`)}
            </span>
          </button>
        )}
        {order.length > 0 && (
          <button class={`launcher-btn${editing ? " primary" : ""}`} onClick={() => setEditing((v) => !v)}>
            {editing ? <CheckIcon /> : <ArrangeIcon />}
            <span>{editing ? tr("Done", "Terminé") : tr("Arrange", "Organiser")}</span>
          </button>
        )}
        {!editing && (
          <button class="launcher-btn" onClick={() => go(STORE_ID)}>
            <StoreIcon />
            <span>Store</span>
          </button>
        )}
      </div>

      <div class="edges-grid" ref={gridRef} data-empty={tr("No Edge to show yet: the Store's catalogue is loading", "Aucun Edge à afficher : le catalogue du Store se charge")}>
        {fit.size > 0 &&
          order.map((s) => {
            const m = byId.get(s.id);
            if (!m) return null;
            return (
              <EdgeTile
                key={m.id}
                m={m}
                fit={fit}
                favorite={s.favorite}
                editing={editing}
                placeholder={ghost?.id === m.id}
                update={updates.get(m.id)}
                job={jobs.get(m.id)}
                onPointerDown={(e) => onPointerDown(e, m.id)}
                onClick={() => onClick(m.id)}
                onFavorite={() => toggleFavorite(m.id)}
                onMenu={() => setMenu(m.id)}
              />
            );
          })}
        {fit.size > 0 &&
          broken.map((p) => (
            <div key={`err:${p.id}`} class="edge broken" style={{ ...tint("#f87171"), width: `${fit.cell}px` }}>
              <span class="edge-icon">!</span>
              <span class="edge-name">{localText(p.name) || p.id}</span>
              <span class="edge-line">{p.error}</span>
            </div>
          ))}
        {fit.size > 0 && available.map((c) => <StoreTile key={`store:${c.id}`} c={c} fit={fit} job={jobs.get(c.id)} />)}
      </div>

      {ghost && ghostModule && (
        <div ref={ghostRef} class="edge ghost" style={{ ...tint(ghostModule.color), left: `${ghost.x}px`, top: `${ghost.y}px`, width: `${ghost.w}px`, height: `${ghost.h}px` }}>
          <span class="edge-icon">
            {ghostModule.art ? <ghostModule.art /> : <ghostModule.icon />}
          </span>
          <span class="edge-name">{ghostModule.name}</span>
        </div>
      )}

      {menuModule && <ActionSheet m={menuModule} pinned={pinned.includes(menuModule.id)} update={updates.get(menuModule.id)} onClose={() => setMenu(undefined)} />}
    </div>
  );
}
