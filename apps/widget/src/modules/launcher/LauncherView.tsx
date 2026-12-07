import type { Ref } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { LAUNCHER_ID, type LauncherCatalogApp, type LauncherItem } from "@raidtech/protocol";
import { useHubStatus } from "../../hooks.ts";
import { HUB_HTTP, hub } from "../../hub.ts";
import { tr } from "../../i18n.ts";
import { useIconColor } from "../../iconColor.ts";
import { ArrangeIcon, CheckIcon, CloseIcon, PlusIcon, SearchIcon, StarIcon } from "../../icons.tsx";
import { useNav } from "../../shell/nav.ts";

/** Favorites first, each group in the user's order: what the grid shows. */
const favoritesFirst = (list: LauncherItem[]) => [...list.filter((i) => i.favorite), ...list.filter((i) => !i.favorite)];

/** Hold a tile this long to rearrange. */
const LONG_PRESS_MS = 500;

interface Press {
  id: string;
  pointerId: number;
  x0: number;
  y0: number;
  /** Last finger position. */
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
  /** What the finger was over at the last move (see `under`); undefined right after the drag starts. */
  lastOver?: string;
  /** Order when the press started: nothing is sent if it did not change. */
  startOrder: string;
  timer?: number;
}

interface Ghost {
  item: LauncherItem;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Moves `dragId` to the place of `targetId` (before it when coming from later or from the other
 * group, after it otherwise); it joins the target's group (favorites or not).
 */
function moveOnto(list: LauncherItem[], dragId: string, targetId: string): LauncherItem[] {
  const from = list.findIndex((i) => i.id === dragId);
  const to = list.findIndex((i) => i.id === targetId);
  if (from < 0 || to < 0 || from === to) return list;
  const target = list[to]!;
  const moved = { ...list[from]!, favorite: !!target.favorite };
  const sameGroup = !!list[from]!.favorite === !!target.favorite;
  const rest = list.filter((i) => i.id !== dragId);
  const at = rest.indexOf(target) + (sameGroup && from < to ? 1 : 0);
  rest.splice(at, 0, moved);
  return favoritesFirst(rest);
}

/** Moves `dragId` to the end of a group (dropped on the group's empty space). */
function moveToGroup(list: LauncherItem[], dragId: string, favorite: boolean): LauncherItem[] {
  const item = list.find((i) => i.id === dragId);
  if (!item || !!item.favorite === favorite) return list;
  const rest = list.filter((i) => i.id !== dragId);
  const moved = { ...item, favorite };
  const lastFav = rest.reduce((at, i, n) => (i.favorite ? n : at), -1);
  rest.splice(favorite ? lastFav + 1 : rest.length, 0, moved);
  return favoritesFirst(rest);
}

function TileIcon({ item }: { item: Pick<LauncherItem, "icon" | "label"> }) {
  return (
    <span class="tile-icon">
      {item.icon ? <img src={HUB_HTTP + item.icon} alt="" draggable={false} /> : <span class="tile-letter">{item.label.slice(0, 1)}</span>}
    </span>
  );
}

/** The tile's color: the one given to the app, or else its icon's dominant color. */
function useTileColor(item: Pick<LauncherItem, "icon" | "color">) {
  const fromIcon = useIconColor(item.color || !item.icon ? undefined : HUB_HTTP + item.icon);
  const color = item.color || fromIcon;
  return color ? { "--tile": color } : undefined;
}

interface TileProps {
  item: LauncherItem;
  editing: boolean;
  launching: boolean;
  placeholder: boolean;
  onPointerDown(e: PointerEvent): void;
  onClick(): void;
  onLaunch(): void;
  onFavorite(): void;
  onRemove(): void;
}

function Tile({ item, editing, launching, placeholder, ...on }: TileProps) {
  return (
    <div
      data-id={item.id}
      role="button"
      tabIndex={0}
      class={`tile${launching ? " launching" : ""}${placeholder ? " placeholder" : ""}`}
      style={useTileColor(item)}
      onPointerDown={on.onPointerDown}
      onContextMenu={(e) => e.preventDefault()}
      onClick={on.onClick}
      onKeyDown={(e) => e.key === "Enter" && on.onLaunch()}
    >
      <TileIcon item={item} />
      <span class="tile-label">{item.label}</span>
      {editing && (
        <>
          <button
            class={`tile-badge fav${item.favorite ? " on" : ""}`}
            aria-label={item.favorite ? tr("Remove from favorites", "Retirer des favoris") : tr("Add to favorites", "Ajouter aux favoris")}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              on.onFavorite();
            }}
          >
            <StarIcon filled={item.favorite} />
          </button>
          <button
            class="tile-badge remove"
            aria-label={tr("Remove", "Retirer")}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              on.onRemove();
            }}
          >
            <CloseIcon />
          </button>
        </>
      )}
    </div>
  );
}

function GhostTile({ ghost, ghostRef }: { ghost: Ghost; ghostRef: Ref<HTMLDivElement> }) {
  return (
    <div ref={ghostRef} class="tile ghost" style={{ left: `${ghost.x}px`, top: `${ghost.y}px`, width: `${ghost.w}px`, height: `${ghost.h}px`, ...useTileColor(ghost.item) }}>
      <TileIcon item={ghost.item} />
      <span class="tile-label">{ghost.item.label}</span>
    </div>
  );
}

export function LauncherView() {
  const status = useHubStatus();
  const { toast } = useNav();
  const [items, setItems] = useState<LauncherItem[] | null>(null);
  const [launching, setLaunching] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const press = useRef<Press | null>(null);
  /** A click that ends a long press or a drag must not launch. */
  const swallowClick = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const favZone = useRef<HTMLDivElement>(null);
  const restZone = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const editingRef = useRef(editing);
  editingRef.current = editing;

  useEffect(() => {
    if (status !== "online") return;
    hub.request<LauncherItem[]>(LAUNCHER_ID, "list").then((l) => setItems(favoritesFirst(l)), (e: Error) => toast(e.message, "error"));
    // Not while a tile is being dragged: the drop sends the whole order anyway.
    return hub.on<LauncherItem[]>(LAUNCHER_ID, "changed", (l) => !press.current?.dragging && setItems(favoritesFirst(l)));
  }, [status]);

  const send = (action: string, payload: unknown) =>
    hub.request<LauncherItem[]>(LAUNCHER_ID, action, payload).then(
      (l) => setItems(favoritesFirst(l)),
      (e: Error) => toast(e.message, "error"),
    );

  const launch = (item: LauncherItem) => {
    setLaunching(item.id);
    setTimeout(() => setLaunching((cur) => (cur === item.id ? null : cur)), 900);
    hub.request(LAUNCHER_ID, "launch", { id: item.id }).catch((e: Error) => toast(e.message, "error"));
  };

  const toggleFavorite = (item: LauncherItem) => {
    setItems((cur) => cur && moveToGroup(cur, item.id, !item.favorite));
    void send("favorite", { id: item.id, value: !item.favorite });
  };

  const remove = (item: LauncherItem) => {
    setItems((cur) => cur && cur.filter((i) => i.id !== item.id));
    void send("remove", { id: item.id });
  };

  // ---- drag to rearrange (pointer events: works with touch and mouse) ----
  //
  // Moves are followed on `window`, not on the tile: every reorder moves the tile in the DOM (and
  // changing group recreates it), which would drop its pointer capture and its handlers mid-drag.

  const orderKey = (list: LauncherItem[] | null) => (list ?? []).map((i) => `${i.id}${i.favorite ? "*" : ""}`).join(",");

  const tileEl = (id: string) => rootRef.current?.querySelector<HTMLElement>(`.tile[data-id="${CSS.escape(id)}"]`) ?? null;

  const placeGhost = (p: Press, x: number, y: number) => {
    const g = ghostRef.current;
    if (!g) return;
    g.style.left = `${x - p.offX}px`;
    g.style.top = `${y - p.offY}px`;
  };

  const startDrag = (p: Press, x: number, y: number) => {
    const item = itemsRef.current?.find((i) => i.id === p.id);
    const el = tileEl(p.id);
    if (!item || !el) return;
    const r = el.getBoundingClientRect();
    // Keep the finger at the same place inside the tile, even if the layout changed meanwhile.
    p.offX = Math.min(Math.max(x - r.left, 0), r.width);
    p.offY = Math.min(Math.max(y - r.top, 0), r.height);
    p.dragging = true;
    p.lastOver = undefined;
    setGhost({ item, x: x - p.offX, y: y - p.offY, w: r.width, h: r.height });
  };

  /** What is under the finger: a tile (its middle part only, so edges do not flicker) or a group's free space. */
  const under = (dragId: string, x: number, y: number): string => {
    const root = rootRef.current;
    if (!root) return "";
    const inside = (el: Element | null | undefined, margin = 0) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const mx = r.width * margin;
      const my = r.height * margin;
      return x >= r.left + mx && x <= r.right - mx && y >= r.top + my && y <= r.bottom - my;
    };
    const tiles = [...root.querySelectorAll<HTMLElement>(".tile[data-id]")];
    const self = tiles.find((el) => el.dataset.id === dragId);
    if (inside(self)) return `t:${dragId}`;
    const over = tiles.find((el) => el.dataset.id !== dragId && inside(el, 0.15));
    if (over) return `t:${over.dataset.id}`;
    if (tiles.some((el) => inside(el))) return "edge";
    if (inside(favZone.current)) return "z:fav";
    if (inside(restZone.current)) return "z:rest";
    return "";
  };

  const hover = (p: Press, x: number, y: number) => {
    const target = under(p.id, x, y);
    // Act only when the finger reaches something new: after a move the tiles shift, and the one
    // now under the finger must not be taken as a new target.
    if (target === p.lastOver) return;
    const first = p.lastOver === undefined;
    p.lastOver = target;
    if (first || target === "edge" || target === "") return;
    if (target.startsWith("t:")) {
      const id = target.slice(2);
      if (id !== p.id) setItems((cur) => cur && moveOnto(cur, p.id, id));
    } else {
      setItems((cur) => cur && moveToGroup(cur, p.id, target === "z:fav"));
    }
  };

  const autoScroll = (y: number) => {
    const stage = rootRef.current?.closest(".stage");
    if (!stage) return;
    const r = stage.getBoundingClientRect();
    const edge = Math.min(90, r.height / 5);
    if (y < r.top + edge) stage.scrollTop -= 14;
    else if (y > r.bottom - edge) stage.scrollTop += 14;
  };

  const onPointerDown = (e: PointerEvent, item: LauncherItem) => {
    if (e.button > 0 || press.current) return;
    swallowClick.current = false;
    const p: Press = { id: item.id, pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, offX: 0, offY: 0, dragging: false, startOrder: orderKey(itemsRef.current) };
    press.current = p;

    const stage = rootRef.current?.closest<HTMLElement>(".stage");
    const scroll0 = stage?.scrollTop ?? 0;

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== p.pointerId) return;
      p.x = ev.clientX;
      p.y = ev.clientY;
      if (p.scrolling) {
        if (stage) stage.scrollTop = scroll0 - (ev.clientY - p.y0);
        return;
      }
      if (!p.dragging) {
        const dist = Math.hypot(ev.clientX - p.x0, ev.clientY - p.y0);
        if (p.held) return; // long press done: the drag starts in a moment
        if (!editingRef.current) {
          // Moving before the long press: the user is scrolling the view. Tiles have touch-action: none
          // (otherwise Chromium cancels the touch as soon as it moves after a long press), so we scroll it.
          if (dist > 10) {
            clearTimeout(p.timer);
            p.scrolling = true;
            swallowClick.current = true;
          }
          return;
        }
        if (dist < 6) return;
        startDrag(p, ev.clientX, ev.clientY);
        return;
      }
      placeGhost(p, ev.clientX, ev.clientY);
      hover(p, ev.clientX, ev.clientY);
      autoScroll(ev.clientY);
    };
    const up = (ev: PointerEvent) => ev.pointerId === p.pointerId && finish(ev.type === "pointerup");

    const finish = (dropped: boolean) => {
      clearTimeout(p.timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      try {
        rootRef.current?.releasePointerCapture(p.pointerId);
      } catch {
        /* not captured */
      }
      if (press.current === p) press.current = null;
      if (!p.dragging) return;
      swallowClick.current = dropped;
      setGhost(null);
      const list = itemsRef.current;
      if (list && orderKey(list) !== p.startOrder) {
        void send("arrange", { items: list.map((i) => ({ id: i.id, favorite: !!i.favorite })) });
      }
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);

    if (editingRef.current) {
      capture(p);
    } else {
      // Long press: rearrange mode, and the tile follows the finger right away.
      p.timer = window.setTimeout(() => {
        if (press.current !== p) return;
        p.held = true;
        swallowClick.current = true;
        capture(p);
        setEditing(true);
        // The layout changes in rearrange mode (favorites zone): measure the tile once it is rendered.
        window.setTimeout(() => press.current === p && startDrag(p, p.x, p.y), 30);
      }, LONG_PRESS_MS);
    }
  };

  /**
   * The finger's events go to the launcher itself, which never moves: the touched tile is moved
   * (or recreated in the other group) while dragging, and a touch whose target left the page
   * never gets its "up" (the tile stayed stuck under the finger).
   */
  const capture = (p: Press) => {
    try {
      rootRef.current?.setPointerCapture(p.pointerId);
    } catch {
      /* pointer already gone */
    }
  };

  // Once a tile is held, the view must not scroll under the finger: Chromium decides that at the
  // start of the touch, so the (non-passive) listener has to be there before any touch begins.
  const hasRoot = items !== null;
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const block = (ev: TouchEvent) => {
      const p = press.current;
      if (p && (p.held || p.dragging || editingRef.current) && ev.cancelable) ev.preventDefault();
    };
    root.addEventListener("touchmove", block, { passive: false });
    return () => root.removeEventListener("touchmove", block);
  }, [hasRoot]);

  // An app that changes place glides from its old place to the new one (FLIP), on the islands' glide (no
  // spring: it stops on its place, never past it), as in the Edges app. Places are kept relative to the launcher (the view scrolls while dragging), and a tile
  // that changed size (the favorites zone appearing, a resize) does not fly.
  const places = useRef<{ order: string; at: Map<string, DOMRect> }>({ order: "", at: new Map() });
  const orderNow = orderKey(items);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const o = root.getBoundingClientRect();
    const tiles = [...root.querySelectorAll<HTMLElement>(".tile[data-id]")];
    const at = new Map(
      tiles.map((el) => {
        const r = el.getBoundingClientRect();
        return [el.dataset.id!, new DOMRect(r.left - o.left, r.top - o.top, r.width, r.height)];
      }),
    );
    const prev = places.current;
    if (prev.order && prev.order !== orderNow) {
      for (const el of tiles) {
        const was = prev.at.get(el.dataset.id!);
        const now = at.get(el.dataset.id!)!;
        if (!was || Math.abs(was.width - now.width) > 1) continue;
        const dx = was.left - now.left;
        const dy = was.top - now.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
          duration: 340,
          easing: "cubic-bezier(0.25, 1, 0.5, 1)",
        });
      }
    }
    places.current = { order: orderNow, at };
  });

  const onClick = (item: LauncherItem) => {
    if (swallowClick.current) {
      swallowClick.current = false;
      return;
    }
    if (!editing) launch(item);
  };

  if (!items) return <div class="empty">{tr("Loading…", "Chargement…")}</div>;

  const favorites = items.filter((i) => i.favorite);
  const others = items.filter((i) => !i.favorite);
  const showGroups = favorites.length > 0 || editing;
  /** Both groups share one width, that of the fuller row: the block is centered and the titles line up. */
  const cols = Math.max(favorites.length, others.length, 1);

  const tile = (item: LauncherItem) => (
    <Tile
      key={item.id}
      item={item}
      editing={editing}
      launching={launching === item.id}
      placeholder={ghost?.item.id === item.id}
      onPointerDown={(e) => onPointerDown(e, item)}
      onClick={() => onClick(item)}
      onLaunch={() => !editing && launch(item)}
      onFavorite={() => toggleFavorite(item)}
      onRemove={() => remove(item)}
    />
  );

  return (
    <div class={`launcher${editing ? " editing" : ""}`} ref={rootRef} style={{ "--cols": cols }}>
      <div class="launcher-bar">
        {editing && (
          <span class="launcher-hint">
            {tr("Drag to rearrange, tap the star to add to favorites", "Glisse pour réorganiser, touche l'étoile pour ajouter aux favoris")}
          </span>
        )}
        <button class="launcher-btn" onClick={() => setAdding(true)}>
          <PlusIcon />
          <span>{tr("Add", "Ajouter")}</span>
        </button>
        {items.length > 0 && (
          <button class={`launcher-btn${editing ? " primary" : ""}`} onClick={() => setEditing((v) => !v)}>
            {editing ? <CheckIcon /> : <ArrangeIcon />}
            <span>{editing ? tr("Done", "Terminé") : tr("Arrange", "Organiser")}</span>
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div class="empty launcher-empty">
          <p>{tr("No apps yet", "Aucune application pour l'instant")}</p>
          <button class="launcher-btn primary" onClick={() => setAdding(true)}>
            <PlusIcon />
            <span>{tr("Add apps", "Ajouter des applications")}</span>
          </button>
        </div>
      ) : showGroups ? (
        <>
          <div class="launcher-group" ref={favZone}>
            <div class="launcher-group-title">
              <StarIcon filled />
              {tr("Favorites", "Favoris")}
            </div>
            {favorites.length ? (
              <div class="launcher-grid">{favorites.map(tile)}</div>
            ) : (
              <div class="launcher-drop">{tr("Drag an app here, or tap its star", "Glisse une application ici, ou touche son étoile")}</div>
            )}
          </div>
          <div class="launcher-group" ref={restZone}>
            <div class="launcher-group-title">{tr("Other apps", "Autres applications")}</div>
            {others.length ? (
              <div class="launcher-grid">{others.map(tile)}</div>
            ) : (
              <div class="launcher-drop">{tr("Drag an app here to remove it from the favorites", "Glisse une application ici pour la retirer des favoris")}</div>
            )}
          </div>
        </>
      ) : (
        <div class="launcher-grid solo">{items.map(tile)}</div>
      )}

      {ghost && <GhostTile ghost={ghost} ghostRef={ghostRef} />}

      {adding && <AddAppsSheet onClose={() => setAdding(false)} onItems={(l) => setItems(favoritesFirst(l))} />}
    </div>
  );
}

/** Apps installed on the PC (Start menu): tap to add, tap again to remove. */
function AddAppsSheet({ onClose, onItems }: { onClose: () => void; onItems: (items: LauncherItem[]) => void }) {
  const { toast } = useNav();
  const [apps, setApps] = useState<LauncherCatalogApp[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  // The first listing extracts every icon on the PC: it can take a few seconds.
  const load = () =>
    hub.request<LauncherCatalogApp[]>(LAUNCHER_ID, "catalog", undefined, 90_000).then(setApps, (e: Error) => setError(e.message));
  useEffect(() => void load(), []);

  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const shown = useMemo(() => {
    const q = norm(query.trim());
    return apps && q ? apps.filter((a) => norm(a.name).includes(q)) : apps;
  }, [apps, query]);

  const toggle = async (app: LauncherCatalogApp) => {
    if (busy) return;
    setBusy(app.appId);
    try {
      const items = await hub.request<LauncherItem[]>(
        LAUNCHER_ID,
        app.itemId ? "remove" : "add",
        app.itemId ? { id: app.itemId } : { appId: app.appId },
      );
      onItems(items);
      toast(app.itemId ? tr(`${app.name} removed`, `${app.name} retirée`) : tr(`${app.name} added`, `${app.name} ajoutée`));
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div class="picker-backdrop" onClick={onClose}>
      <div class="picker" onClick={(e) => e.stopPropagation()}>
        <div class="picker-head">
          <strong>{tr("Add apps", "Ajouter des applications")}</strong>
          <label class="picker-search">
            <SearchIcon />
            <input
              type="search"
              value={query}
              placeholder={tr("Search", "Rechercher")}
              onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
            />
          </label>
          <button class="hub-panel-close" aria-label={tr("Close", "Fermer")} onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        <div class="picker-list">
          {error ? (
            <div class="empty">{error}</div>
          ) : !shown ? (
            <div class="empty">{tr("Looking for the PC's apps…", "Recherche des applications du PC…")}</div>
          ) : shown.length === 0 ? (
            <div class="empty">{tr("No app found", "Aucune application trouvée")}</div>
          ) : (
            shown.map((app) => (
              <button
                key={app.appId}
                class={`picker-app${app.itemId ? " added" : ""}${busy === app.appId ? " busy" : ""}`}
                onClick={() => void toggle(app)}
              >
                <span class="picker-icon">
                  {app.icon ? <img src={HUB_HTTP + app.icon} alt="" loading="lazy" draggable={false} /> : <span class="tile-letter">{app.name.slice(0, 1)}</span>}
                  {app.itemId && (
                    <span class="picker-check">
                      <CheckIcon />
                    </span>
                  )}
                </span>
                <span class="picker-name">{app.name}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
