// Small pieces the five FlareSync pages share: item picture with its rarity stripe, chips, empty states, numbers.
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { locale, tr } from "../../../apps/widget/src/i18n.ts";
import { clock, imgSrc, num, txt } from "../store.ts";
import type { ItemRef } from "../types.ts";

/** Rarities, lowest first (ArcTracker's order). */
const RARITIES = ["common", "uncommon", "rare", "epic", "legendary"];
export const rarityKey = (r: string | undefined) => {
  const k = (r ?? "").toLowerCase();
  return RARITIES.includes(k) ? k : "none";
};
/** -1 when unknown. */
export const rarityRank = (r: string | undefined) => RARITIES.indexOf(rarityKey(r));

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
