/**
 * The Edges app: every Edge (module installed from the Store) in one place, with a line of live state on each
 * tile. Only the Edges pinned to the dock (one of its free slots) get their own dock button; the others open from
 * here or from the home screen.
 * Long press (or the ⋯ button) on a tile: pin to the dock, update, see in the Store, uninstall.
 */
import { useEffect, useReducer, useRef, useState } from "preact/hooks";
import { DOCK_SLOTS, STORE_ID, type CatalogItem, type StoreJob, type StoreState } from "@raidtech/protocol";
import { HUB_HTTP, hub } from "../../hub.ts";
import { tr } from "../../i18n.ts";
import { CloseIcon, DownloadIcon, GridIcon, MoreIcon, PinIcon, PlusIcon, StoreIcon, TrashIcon } from "../../icons.tsx";
import { localText, useStoreState } from "../../packages.ts";
import { AlertDot } from "../../shell/AlertDot.tsx";
import { useNav } from "../../shell/nav.ts";
import { dockLayout, saveDockLayout, useModules, withPinned } from "../registry.ts";
import type { ModuleAlert, ModuleGlance, WidgetModule } from "../types.ts";
import "./edges.css";

type Filter = "all" | "live" | "pinned";

const LONG_PRESS_MS = 450;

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

/** Calls the tile's hook only when the module has one: stable per module (tiles are keyed by id). */
function useGlance(m: WidgetModule): ModuleGlance {
  return m.useGlance ? m.useGlance() : null;
}

/** Long press without moving: opens the actions. A press that becomes a scroll does nothing. */
function useLongPress(onLong: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const start = useRef<{ x: number; y: number }>();
  const fired = useRef(false);
  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
  };
  return {
    fired,
    handlers: {
      onPointerDown(e: PointerEvent) {
        fired.current = false;
        start.current = { x: e.clientX, y: e.clientY };
        cancel();
        timer.current = setTimeout(() => {
          fired.current = true;
          onLong();
        }, LONG_PRESS_MS);
      },
      onPointerMove(e: PointerEvent) {
        const s = start.current;
        if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 12) cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      onContextMenu(e: Event) {
        e.preventDefault();
      },
    },
  };
}

/* ---------- tiles ---------- */

function EdgeTile({
  m,
  filter,
  pinned,
  update,
  job,
  onMenu,
}: {
  m: WidgetModule;
  filter: Filter;
  pinned: boolean;
  update?: CatalogItem;
  job?: StoreJob;
  onMenu(): void;
}) {
  const { go } = useNav();
  const glance = useGlance(m);
  const press = useLongPress(onMenu);
  const live = glanceLive(glance);
  if (filter === "live" && !live) return null;
  if (filter === "pinned" && !pinned) return null;

  const busy = job && job.phase !== "error";
  const pct = Math.round((job?.progress ?? 0) * 100);
  let line = glanceText(glance);
  if (busy) line = job.phase === "downloading" ? tr(`Updating… ${pct} %`, `Mise à jour… ${pct} %`) : tr("Installing…", "Installation…");

  return (
    <div class={`edge-tile${live ? " live" : ""}`}>
      <button
        class="edge-tile-main"
        {...press.handlers}
        onClick={() => {
          if (!press.fired.current) go(m.id);
        }}
      >
        <span class="edge-tile-icon">
          <m.icon />
          {m.useAlert && <AlertDot use={m.useAlert} />}
        </span>
        <span class="edge-tile-text">
          <strong>{m.name}</strong>
          {line && <small class={live ? "live" : ""}>{line}</small>}
          {!busy && update && <small class="edge-tile-update">{tr("Update available", "Mise à jour disponible")}</small>}
        </span>
      </button>
      {pinned && (
        <span class="edge-tile-pin" aria-label={tr("In the dock", "Dans le dock")}>
          <PinIcon filled />
        </span>
      )}
      <button class="edge-tile-more" onClick={onMenu} aria-label={tr(`${m.name}: more`, `${m.name} : plus d'options`)}>
        <MoreIcon />
      </button>
      {busy && (
        <span class="edge-tile-progress">
          <span style={{ width: `${job.phase === "downloading" ? pct : 100}%` }} />
        </span>
      )}
    </div>
  );
}

function CatalogIcon({ src }: { src?: string }) {
  const [broken, setBroken] = useState(false);
  return src && !broken ? <img class="pkg-icon" src={`${HUB_HTTP}${src}`} alt="" draggable={false} onError={() => setBroken(true)} /> : <GridIcon />;
}

/** No Edge yet: a few from the catalogue, to install from here. */
function Suggestions({ items, jobs }: { items: CatalogItem[]; jobs: Map<string, StoreJob> }) {
  const { toast } = useNav();
  return (
    <>
      {items.map((c) => {
        const job = jobs.get(c.id);
        const busy = job && job.phase !== "error";
        return (
          <div key={c.id} class="edge-tile suggestion">
            <button class="edge-tile-main" disabled={!c.compatible || !!busy} onClick={() => storeAct("install", c.id, toast)}>
              <span class="edge-tile-icon">
                <CatalogIcon src={c.icon} />
              </span>
              <span class="edge-tile-text">
                <strong>{localText(c.name) || c.id}</strong>
                <small>{busy ? tr("Installing…", "Installation…") : c.compatible ? localText(c.description) : c.reason}</small>
              </span>
              {!busy && c.compatible && (
                <span class="edge-install" aria-hidden="true">
                  <DownloadIcon />
                </span>
              )}
            </button>
          </div>
        );
      })}
    </>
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
        <div class="edge-sheet-head">
          <span class="edge-tile-icon">
            <m.icon />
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

export function EdgesView() {
  const { edges, pinned } = useModules();
  const store = useStoreState();
  const { go } = useNav();
  const [filter, setFilter] = useState<Filter>("all");
  const [menu, setMenu] = useState<string>();

  const catalog = store.catalog?.modules ?? [];
  const jobs = new Map((store.jobs ?? []).map((j) => [j.id, j]));
  const updates = new Map(catalog.filter((c) => c.update).map((c) => [c.id, c]));
  const broken = store.packages.filter((p) => p.error);
  const suggestions = edges.length ? [] : catalog.filter((c) => !c.installed).slice(0, 3);
  const menuModule = menu ? edges.find((m) => m.id === menu) : undefined;

  const count = edges.length;
  const sub = [
    count === 0 ? tr("No Edge installed", "Aucun Edge installé") : count === 1 ? "1 Edge" : `${count} Edges`,
    updates.size ? (updates.size === 1 ? tr("1 update", "1 mise à jour") : tr(`${updates.size} updates`, `${updates.size} mises à jour`)) : "",
  ].filter(Boolean);

  const filters: [Filter, string][] = [
    ["all", tr("All", "Tous")],
    ["live", tr("Live", "En direct")],
    ["pinned", tr("In the dock", "Dans le dock")],
  ];

  return (
    <div class="edges">
      <header class="edges-head">
        <h1>Edges</h1>
        <span class="edges-sub">{sub.join(" · ")}</span>
        {count > 0 && (
          <div class="edges-filters" role="tablist">
            {filters.map(([f, label]) => (
              <button key={f} role="tab" aria-selected={filter === f} class={filter === f ? "on" : ""} onClick={() => setFilter(f)}>
                {label}
              </button>
            ))}
          </div>
        )}
      </header>

      <div
        class="edges-grid"
        data-empty={filter === "live" ? tr("No Edge is live right now", "Aucun Edge en direct pour l'instant") : tr("No Edge in the dock: long press a tile to pin one", "Aucun Edge dans le dock : appui long sur une tuile pour en épingler un")}
      >
        {edges.map((m) => (
          <EdgeTile
            key={m.id}
            m={m}
            filter={filter}
            pinned={pinned.includes(m.id)}
            update={updates.get(m.id)}
            job={jobs.get(m.id)}
            onMenu={() => setMenu(m.id)}
          />
        ))}
        {filter === "all" &&
          broken.map((p) => (
            <div key={`err:${p.id}`} class="edge-tile broken">
              <div class="edge-tile-main">
                <span class="edge-tile-icon">!</span>
                <span class="edge-tile-text">
                  <strong>{localText(p.name) || p.id}</strong>
                  <small>{p.error}</small>
                </span>
              </div>
            </div>
          ))}
        {filter === "all" && <Suggestions items={suggestions} jobs={jobs} />}
        {filter === "all" && (
          <button class="edge-add" onClick={() => go(STORE_ID)}>
            <span class="edge-add-icon">
              <PlusIcon />
            </span>
            <span class="edge-tile-text">
              <strong>{tr("Add Edges", "Ajouter des Edges")}</strong>
              <small>{tr("Open the Store", "Ouvre le Store")}</small>
            </span>
          </button>
        )}
      </div>

      {menuModule && (
        <ActionSheet m={menuModule} pinned={pinned.includes(menuModule.id)} update={updates.get(menuModule.id)} onClose={() => setMenu(undefined)} />
      )}
    </div>
  );
}
