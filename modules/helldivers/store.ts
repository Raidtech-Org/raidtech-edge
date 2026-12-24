// Edge side: the war shared by the view, the island, the alert dot and the Edges tile (one subscription and one
// request, whatever the number of components), and the island's pop-ups.
import { useEffect, useReducer } from "preact/hooks";
import * as hooks from "../../apps/widget/src/hooks.ts";
import { useNow } from "../../apps/widget/src/hooks.ts";
import { hub } from "../../apps/widget/src/hub.ts";
import { locale, tr } from "../../apps/widget/src/i18n.ts";
import type { ModuleGlance } from "../../apps/widget/src/modules/types.ts";
import { createPopupQueue } from "../flaresync/popupQueue.ts";
import { HD_ID, type HdAlert, type HdSettings, type HdState } from "./types.ts";

/** How long a pop-up stays in the island (while an island shows it). */
export const POPUP_MS = 6000;
/** A pop-up nobody could show for this long is old news. */
const POPUP_MAX_AGE_MS = 10 * 60_000;

let state: HdState | undefined;
let started = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((cb) => cb());

/** Alerts already seen (or there before this page loaded): only the ones after go to the island. */
const seen = new Set<string>();
let primed = false;
/** The new Major Order not looked at yet: the red dot on DiverLink's icon. */
let unseenOrder: number | undefined;

const popups = createPopupQueue<HdAlert>({
  ms: POPUP_MS,
  max: 5,
  maxAgeMs: POPUP_MAX_AGE_MS,
  timers: { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>), now: () => Date.now() },
  onChange: emit,
});

function set(s: HdState) {
  const fresh = s.alerts.filter((a) => !seen.has(a.id));
  for (const a of s.alerts) seen.add(a.id);
  // The first state after a reload is not news; neither is an alert older than a pop-up could still be.
  if (primed) {
    const news = fresh.filter((a) => Date.now() - a.at < POPUP_MAX_AGE_MS);
    popups.add(news);
    const order = news.find((a) => a.kind === "order");
    if (order && s.order) unseenOrder = s.order.id;
  }
  primed = true;
  state = s;
  emit();
}

function refresh() {
  if (hub.status !== "online") return;
  hub.request<HdState>(HD_ID, "state", undefined, 25_000).then(set, () => {});
}

function start() {
  if (started) return;
  started = true;
  hub.on<HdState>(HD_ID, "state", set);
  hub.onStatus(() => {
    if (hub.status === "online") refresh();
    else {
      state = undefined;
      emit();
    }
  });
  refresh();
}

/** The war (undefined until the hub answers, or while it is offline). */
export function useWar(): HdState | undefined {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    start();
    const cb = () => bump(undefined);
    listeners.add(cb);
    cb();
    return () => void listeners.delete(cb);
  }, []);
  return state;
}

export const warRequest = (action: string, payload?: unknown) =>
  hub.request<HdState>(HD_ID, action, payload, 45_000).then((s) => {
    set(s);
    return s;
  });

export const saveSettings = (patch: Partial<HdSettings>) => warRequest("settings", patch);

export const currentPopup = () => popups.current();
export const dropPopup = () => popups.drop();
/** An island able to show the pop-ups is on screen (their time runs only then); returns its goodbye. */
export const watchPopups = () => popups.watch();

/** DiverLink was opened on its war page: the new order is seen. */
export function orderSeen() {
  if (unseenOrder === undefined) return;
  unseenOrder = undefined;
  emit();
}

/** The hub's Lite mode (hubs before 0.13 have no useLite: treated as off). */
export const useLite: () => boolean = typeof hooks.useLite === "function" ? hooks.useLite : () => false;

/** "4 d 12 h", "3 h 05", "12 min", "45 s". */
export function span(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.ceil(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ${String(m % 60).padStart(2, "0")}`;
  return tr(`${Math.floor(h / 24)} d ${h % 24} h`, `${Math.floor(h / 24)} j ${h % 24} h`);
}

/** 27 793 → "27,793" / "27 793"; 1 200 000 → "1.2 M" when `short`. */
export function count(n: number, short = false) {
  if (short && n >= 1_000_000) return `${(n / 1_000_000).toLocaleString(locale(), { maximumFractionDigits: n >= 10_000_000 ? 0 : 1 })} M`;
  if (short && n >= 10_000) return `${Math.round(n / 1000).toLocaleString(locale())} k`;
  return Math.round(n).toLocaleString(locale());
}

/** 0.7514 → "75.1 %" (French) / "75.1%". */
export const percent = (v: number) => {
  const n = (v * 100).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return tr(`${n}%`, `${n} %`);
};

export const day = (ms: number) => new Date(ms).toLocaleDateString(locale(), { day: "numeric", month: "short" });

/** Line on the Edges tile: a defense of the order, else the order and its time left, else the fronts. */
export function useWarGlance(): ModuleGlance {
  const s = useWar();
  const now = useNow(30_000).getTime();
  if (!s) return null;
  if (!s.fetchedAt) return s.error ? tr("War unavailable", "Guerre indisponible") : null;
  const o = s.order;
  if (o && o.endsAt > now) {
    const done = o.tasks.filter((t) => t.done).length;
    return tr(`${o.title} · ${done} of ${o.tasks.length} · ${span(o.endsAt - now)} left`, `${o.title} · ${done} sur ${o.tasks.length} · encore ${span(o.endsAt - now)}`);
  }
  const defenses = s.fronts.filter((f) => f.kind === "defense").length;
  if (defenses) return defenses === 1 ? tr("1 planet to defend", "1 planète à défendre") : tr(`${defenses} planets to defend`, `${defenses} planètes à défendre`);
  return tr(`${s.fronts.length} fronts · ${count(s.players, true)} Helldivers`, `${s.fronts.length} fronts · ${count(s.players, true)} Helldivers`);
}

/** Red dot while a new Major Order has not been looked at. */
export function useWarAlert() {
  useWar();
  return unseenOrder !== undefined;
}
