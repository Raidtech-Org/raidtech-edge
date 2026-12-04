import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { DOCK_SLOTS } from "@raidtech/protocol";
import { tr } from "../i18n.ts";
import { CheckIcon, CloseIcon, PlusIcon } from "../icons.tsx";
import { dockSlots, isEdge, isFixed, saveDockLayout, useModules, withSlots } from "../modules/registry.ts";
import type { WidgetModule } from "../modules/types.ts";
import { AlertDot } from "./AlertDot.tsx";
import { DockFooter } from "./HubStatus.tsx";
import { useNav } from "./nav.ts";

const LONG_PRESS_MS = 500;

interface Press {
  id: string;
  pointerId: number;
  x0: number;
  y0: number;
  timer?: number;
  movable: boolean;
  dragging: boolean;
  /** Where the dragged button sat when the drag started (offsetLeft / offsetTop). */
  left0: number;
  top0: number;
  startOrder: string;
}

/**
 * The dock, like the Windows taskbar: Home, Edges and Apps are fixed at the top, then up to DOCK_SLOTS apps of the
 * user's. A long press on any button switches to edit mode: the user's apps wiggle, can be dragged to another
 * place and removed with their cross; a + button opens the list of the other apps. A tap outside, or OK, ends it.
 */
export function Dock({ activeId }: { activeId: string }) {
  const { visible, all, layout } = useModules();
  const { go, toast } = useNav();
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [drag, setDrag] = useState<{ id: string; order: string[]; x: number; y: number } | null>(null);
  const dockRef = useRef<HTMLElement>(null);
  const press = useRef<Press | null>(null);
  const editingRef = useRef(false);
  const swallowClick = useRef(false);
  const dragOrder = useRef<string[] | null>(null);
  editingRef.current = editing;

  const fixed = visible.filter(isFixed);
  const saved = dockSlots(layout);
  const loaded = saved.filter((id) => all.some((m) => m.id === id));
  const order = drag?.order ?? loaded;
  const slots = order.flatMap((id) => all.find((m) => m.id === id) ?? []);
  const candidates = all.filter((m) => !isFixed(m) && !saved.includes(m.id));

  /** Saves the user's apps; ids of apps not loaded yet keep their place at the end. */
  const save = (ids: string[]) =>
    saveDockLayout(withSlots([...ids, ...saved.filter((id) => !ids.includes(id) && !loaded.includes(id))])).catch((e: Error) =>
      toast(e.message, "error"),
    );

  const stopEditing = () => {
    setEditing(false);
    setPicking(false);
  };

  // The dragged button follows the finger: its offset is measured once the new order is on screen.
  useLayoutEffect(() => {
    const p = press.current;
    const el = drag && dockRef.current?.querySelector<HTMLElement>(`[data-slot="${drag.id}"]`);
    if (!p || !drag || !el) return;
    el.style.translate = `${drag.x - p.x0 - (el.offsetLeft - p.left0)}px ${drag.y - p.y0 - (el.offsetTop - p.top0)}px`;
  }, [drag]);

  // A dock button held down must not scroll or zoom anything: decided by Chromium when the touch starts.
  useEffect(() => {
    const dock = dockRef.current;
    if (!dock) return;
    const block = (ev: TouchEvent) => press.current && ev.cancelable && ev.preventDefault();
    dock.addEventListener("touchmove", block, { passive: false });
    return () => dock.removeEventListener("touchmove", block);
  }, []);

  const startDrag = (p: Press) => {
    const el = dockRef.current?.querySelector<HTMLElement>(`[data-slot="${p.id}"]`);
    if (!el) return;
    p.dragging = true;
    p.left0 = el.offsetLeft;
    p.top0 = el.offsetTop;
    try {
      dockRef.current?.setPointerCapture(p.pointerId);
    } catch {
      /* pointer already gone */
    }
    dragOrder.current = [...loaded];
    setDrag({ id: p.id, order: [...loaded], x: p.x0, y: p.y0 });
  };

  /** Puts the dragged app where the finger is, among the user's apps (along the dock). */
  const dragTo = (p: Press, x: number, y: number) => {
    const dock = dockRef.current;
    if (!dock) return;
    const column = getComputedStyle(dock).flexDirection === "column";
    const others = [...dock.querySelectorAll<HTMLElement>("[data-slot]")].filter((el) => el.dataset.slot !== p.id);
    const before = others.filter((el) => {
      const r = el.getBoundingClientRect();
      return column ? r.top + r.height / 2 < y : r.left + r.width / 2 < x;
    }).length;
    const ids = others.map((el) => el.dataset.slot!);
    ids.splice(before, 0, p.id);
    dragOrder.current = ids;
    setDrag({ id: p.id, order: ids, x, y });
  };

  const onPointerDown = (e: PointerEvent, m: WidgetModule) => {
    if (e.button > 0 || press.current) return;
    swallowClick.current = false;
    const p: Press = {
      id: m.id,
      pointerId: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      movable: !isFixed(m),
      dragging: false,
      left0: 0,
      top0: 0,
      startOrder: loaded.join(","),
    };
    press.current = p;

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== p.pointerId) return;
      if (!p.dragging) {
        const dist = Math.hypot(ev.clientX - p.x0, ev.clientY - p.y0);
        if (!editingRef.current) {
          if (dist > 12) clearTimeout(p.timer); // not a long press
          return;
        }
        if (!p.movable || dist < 6) return;
        startDrag(p);
      }
      dragTo(p, ev.clientX, ev.clientY);
    };
    const up = (ev: PointerEvent) => ev.pointerId === p.pointerId && finish();
    const finish = () => {
      clearTimeout(p.timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      try {
        dockRef.current?.releasePointerCapture(p.pointerId);
      } catch {
        /* not captured */
      }
      if (press.current === p) press.current = null;
      if (!p.dragging) return;
      swallowClick.current = true;
      const el = dockRef.current?.querySelector<HTMLElement>(`[data-slot="${p.id}"]`);
      if (el) el.style.translate = "";
      const final = dragOrder.current;
      dragOrder.current = null;
      setDrag(null);
      if (final && final.join(",") !== p.startOrder) void save(final);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);

    if (!editingRef.current) {
      p.timer = window.setTimeout(() => {
        if (press.current !== p) return;
        swallowClick.current = true;
        setEditing(true);
        navigator.vibrate?.(15);
      }, LONG_PRESS_MS);
    }
  };

  const onClick = (m: WidgetModule) => {
    if (swallowClick.current) {
      swallowClick.current = false;
      return;
    }
    if (!editing) go(m.id);
  };

  const button = (m: WidgetModule, custom: boolean) => (
    <div key={m.id} class={`dock-item${drag?.id === m.id ? " dragging" : ""}`} data-slot={custom ? m.id : undefined}>
      <button
        class={`dock-btn${m.id === activeId ? " active" : ""}`}
        onPointerDown={(e) => onPointerDown(e, m)}
        onClick={() => onClick(m)}
        aria-label={m.name}
      >
        <span class="dock-icon">
          <m.icon />
          {m.useAlert && !editing && <AlertDot use={m.useAlert} />}
        </span>
        <span class="dock-label">{m.name}</span>
      </button>
      {editing && custom && (
        <button
          class="dock-remove"
          aria-label={tr(`Remove ${m.name} from the dock`, `Retirer ${m.name} du dock`)}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => void save(loaded.filter((id) => id !== m.id))}
        >
          <CloseIcon />
        </button>
      )}
    </div>
  );

  return (
    <>
      {editing && <div class="dock-scrim" onClick={stopEditing} />}
      <nav class={`dock${editing ? " editing" : ""}`} ref={dockRef} onContextMenu={(e) => e.preventDefault()}>
        {fixed.map((m) => button(m, false))}
        {slots.length > 0 && <span class="dock-sep" />}
        {slots.map((m) => button(m, true))}
        {editing && saved.length < DOCK_SLOTS && (
          <button class="dock-add" onClick={() => setPicking(true)} aria-label={tr("Add an app to the dock", "Ajouter une app au dock")}>
            <PlusIcon />
          </button>
        )}
        {editing ? (
          <button class="dock-done" onClick={stopEditing}>
            <CheckIcon />
            <span>OK</span>
          </button>
        ) : (
          <DockFooter />
        )}
      </nav>
      {picking && (
        <DockPicker
          apps={candidates}
          left={DOCK_SLOTS - saved.length}
          onPick={(id) => {
            void save([...loaded, id]);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  );
}

/** The apps that can go in the dock: every one not there yet. */
function DockPicker({ apps, left, onPick, onClose }: { apps: WidgetModule[]; left: number; onPick(id: string): void; onClose(): void }) {
  return (
    <div class="dock-picker-backdrop" onClick={onClose}>
      <div class="dock-picker" role="dialog" aria-label={tr("Add to the dock", "Ajouter au dock")} onClick={(e) => e.stopPropagation()}>
        <div class="dock-picker-head">
          <div>
            <strong>{tr("Add to the dock", "Ajouter au dock")}</strong>
            <small>{left === 1 ? tr("1 place left", "1 place libre") : tr(`${left} places left`, `${left} places libres`)}</small>
          </div>
          <button class="dock-picker-close" onClick={onClose} aria-label={tr("Close", "Fermer")}>
            <CloseIcon />
          </button>
        </div>
        {apps.length ? (
          <div class="dock-picker-list">
            {apps.map((m) => (
              <button key={m.id} class="dock-picker-app" onClick={() => onPick(m.id)}>
                <span class="dock-picker-icon">
                  <m.icon />
                </span>
                <span class="dock-picker-text">
                  <strong>{m.name}</strong>
                  <small>{isEdge(m) ? "Edge" : tr("Built-in", "Intégré")}</small>
                </span>
                <PlusIcon />
              </button>
            ))}
          </div>
        ) : (
          <p class="dock-picker-empty">{tr("Every app is already in the dock.", "Toutes les apps sont déjà dans le dock.")}</p>
        )}
      </div>
    </div>
  );
}
