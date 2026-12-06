// Small pieces the five FlareSync pages share: item picture with its rarity stripe, chips, empty states, numbers.
import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { locale, tr } from "../../../apps/widget/src/i18n.ts";
import { clock, imgSrc, num, txt } from "../store.ts";
import type { ItemRef } from "../types.ts";

/** Rarities, lowest first (ArcTracker's order). */
const RARITIES = ["common", "uncommon", "rare", "epic", "legendary"];
export const rarityKey = (r: string | undefined) => {
  const k = (r ?? "").toLowerCase();
  return RARITIES.includes(k) ? k : "none";
};

/** A real, finite number (missing fields and NaN are simply not shown). */
export const has = (n: number | undefined): n is number => typeof n === "number" && Number.isFinite(n);

/** "+1 200" / "−300" / "0". */
export const signed = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + num(Math.abs(n));
export const tone = (n: number) => (n > 0 ? "pos" : n < 0 ? "neg" : "");

/** Reward ids the item list does not know. */
const SPECIAL: Record<string, () => string> = {
  coins: () => tr("Coins", "Pièces"),
  raider_tokens: () => tr("Raider tokens", "Jetons de raider"),
};
/** An item's name in the Edge's language. */
export const itemName = (it: ItemRef) => (it.name.en === it.id && SPECIAL[it.id] ? SPECIAL[it.id]!() : txt(it.name) || it.id);

/** "5 Dec · 21:40" (nothing when the API gave no time). */
export function when(at: number) {
  if (!has(at) || at <= 0) return "";
  const d = new Date(at);
  return `${d.toLocaleDateString(locale(), { day: "numeric", month: "short" })} · ${clock(at)}`;
}

/** "23 min" / "45 s". */
export const duration = (s: number) => (s >= 60 ? `${Math.round(s / 60)} min` : `${Math.round(s)} s`);

/** Item picture through the hub, rarity stripe under it, a stack count in the corner. */
export function ItemImg({ item, qty, small }: { item: ItemRef; qty?: number; small?: boolean }) {
  const [broken, setBroken] = useState(false);
  const src = imgSrc(item.img);
  return (
    <span class={`fs-img fs-r-${rarityKey(item.rarity)}${small ? " small" : ""}`}>
      {src && !broken ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
      ) : (
        <i>{itemName(item).slice(0, 2)}</i>
      )}
      {has(qty) && qty > 1 && <b>×{num(qty)}</b>}
    </span>
  );
}

/** Pill chip with an optional counter (filters, sorts). */
export function Chip({ on, count, onPress, children }: { on: boolean; count?: number; onPress(): void; children: ComponentChildren }) {
  return (
    <button class={`fs-chip${on ? " on" : ""}`} aria-pressed={on} onClick={onPress}>
      {children}
      {has(count) && <em>{num(count)}</em>}
    </button>
  );
}

/** A short, friendly line where a list has nothing. */
export const Empty = ({ children }: { children: ComponentChildren }) => <p class="fs-empty">{children}</p>;

/** Thin progress bar. */
export const Bar = ({ value, max, ok }: { value: number; max: number; ok?: boolean }) => (
  <span class={`fs-bar${ok ? " ok" : ""}`}>
    <i style={{ width: `${max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0}%` }} />
  </span>
);

/** Page state kept while the Edge runs (switching tabs remounts the pages). */
const kept = new Map<string, unknown>();
export function useKept<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(kept.has(key) ? (kept.get(key) as T) : init);
  return [
    v,
    (x: T) => {
      kept.set(key, x);
      setV(x);
    },
  ];
}

/** How many cards fit, per list, kept so a remounted page shows the right count at once. */
const fits = new Map<string, number>();

/**
 * Pages instead of a scroll bar: the list is a CSS grid with fixed rows (`grid-auto-rows`), so the cards that fit are
 * its columns × the rows its height takes. `reset` (a filter, a sort) sends the list back to its first page.
 */
export function usePager<T>(items: T[], id: string, reset = "") {
  const ref = useRef<HTMLUListElement>(null);
  const [per, setPer] = useState(fits.get(id) ?? 1);
  const [st, setSt] = useKept(`${id}:page`, { k: reset, p: 0 });
  const pages = Math.max(1, Math.ceil(items.length / per));
  const page = Math.min(st.k === reset ? st.p : 0, pages - 1);
  const go = (p: number) => setSt({ k: reset, p: Math.max(0, Math.min(pages - 1, p)) });
  const shown = items.length > 0;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      const cols = cs.gridTemplateColumns.split(" ").filter(Boolean).length || 1;
      const rowH = parseFloat(cs.gridAutoRows);
      const gap = parseFloat(cs.rowGap) || 0;
      if (!(rowH > 0) || el.clientHeight <= 0) return;
      const n = cols * Math.max(1, Math.floor((el.clientHeight + gap) / (rowH + gap)));
      fits.set(id, n);
      setPer(n);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [shown]);

  // A horizontal swipe on the list turns the page, as on the Xeneon's other lists.
  const x0 = useRef(NaN);
  const list = {
    ref,
    onPointerDown: (e: PointerEvent) => (x0.current = e.clientX),
    onPointerUp: (e: PointerEvent) => {
      const dx = e.clientX - x0.current;
      x0.current = NaN;
      if (Math.abs(dx) > 60) go(page + (dx < 0 ? 1 : -1));
    },
  };
  return { items: items.slice(page * per, page * per + per), page, pages, go, list };
}

const Chevron = ({ left }: { left?: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={left ? "M14.5 5.5 8 12l6.5 6.5" : "M9.5 5.5 16 12l-6.5 6.5"} />
  </svg>
);

/** ‹ 2 / 5 › (nothing when everything fits). */
export function Pager({ page, pages, go }: { page: number; pages: number; go(p: number): void }) {
  if (pages <= 1) return null;
  return (
    <div class="fs-pager">
      <button class="fs-pg" disabled={page === 0} aria-label={tr("Previous page", "Page précédente")} onClick={() => go(page - 1)}>
        <Chevron left />
      </button>
      <span>
        <b>{page + 1}</b> / {pages}
      </span>
      <button class="fs-pg" disabled={page >= pages - 1} aria-label={tr("Next page", "Page suivante")} onClick={() => go(page + 1)}>
        <Chevron />
      </button>
    </div>
  );
}

/** Label on the left, value on the right, on one line (stats, summaries, workshop). */
export const Line = ({ label, children, cls }: { label: ComponentChildren; children: ComponentChildren; cls?: string }) => (
  <div class={`fs-line${cls ? ` ${cls}` : ""}`}>
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);
