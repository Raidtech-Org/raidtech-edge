// Stash: ArcTracker's figures (slots used, value) and its categories on the left (one touched filters the items), the
// items in pages by value, and the loadout ("arsenal") by slot on the right.
import { tr } from "../../../apps/widget/src/i18n.ts";
import { num } from "../store.ts";
import type { FlareState, StashState } from "../types.ts";
import { Empty, has, ItemImg, itemName, Line, Pager, useKept, usePager } from "./parts.tsx";

const CATS: Record<string, () => string> = {
  augments: () => tr("Augments", "Augmentations"),
  shields: () => tr("Shields", "Boucliers"),
  weapons: () => tr("Weapons", "Armes"),
  ammunition: () => tr("Ammunition", "Munitions"),
  mods: () => tr("Mods", "Modifications"),
  quickUse: () => tr("Quick use", "Utilisation rapide"),
  keys: () => tr("Keys", "Clés"),
  craftingMaterials: () => tr("Materials", "Matériaux"),
  misc: () => tr("Misc", "Divers"),
};
const catName = (k: string) => CATS[k]?.() ?? k;
const SLOTS: Record<StashState["loadout"][number]["slot"], () => string> = {
  equipment: () => tr("Augment & shield", "Augmentation et bouclier"),
  weapons: () => tr("Weapons", "Armes"),
  backpack: () => tr("Backpack", "Sac à dos"),
  quick: () => tr("Quick use", "Utilisation rapide"),
  safe: () => tr("Safe pocket", "Poche sécurisée"),
};

export function Stash({ s }: { s: FlareState }) {
  const st = s.stash;
  const [cat, setCat] = useKept<string | undefined>("stash-cat", undefined);
  const items = (st?.items ?? []).filter((i) => !cat || i.cat === cat);
  const pager = usePager(items, "stash", cat ?? "");
  if (!st || (!st.items.length && !st.categories.length))
    return (
      <section class="ar-panel fs-page-empty">
        <h3 class="ar-h">{tr("Stash", "Réserve")}</h3>
        <Empty>{tr("Your stash looks empty, or ArcTracker has not synced it yet.", "Ta réserve semble vide, ou ArcTracker ne l'a pas encore synchronisée.")}</Empty>
      </section>
    );
  const cats = st.categories.filter((c) => c.stacks > 0).sort((a, b) => b.value - a.value);

  return (
    <div class="fs-stash">
      <section class="ar-panel fs-raid-sum">
        <h3 class="ar-h">{tr("Stash", "Réserve")}</h3>
        <dl class="fs-stats small cols">
          {has(st.used) && <Line label={tr("Slots", "Emplacements")}>{has(st.max) ? `${num(st.used)} / ${num(st.max)}` : num(st.used)}</Line>}
          {has(st.value) && (
            <Line label={tr("Value", "Valeur")} cls="xp">
              {num(st.value)}
            </Line>
          )}
        </dl>
        {cats.length > 0 && (
          <>
            <h3 class="ar-h">{tr("Categories", "Catégories")}</h3>
            <ul class="fs-cats">
              {cats.map((c) => (
                <li key={c.key}>
                  <button class={`fs-cat${cat === c.key ? " on" : ""}`} aria-pressed={cat === c.key} onClick={() => setCat(cat === c.key ? undefined : c.key)}>
                    <span>{catName(c.key)}</span>
                    <small>{num(c.stacks)}</small>
                    <b>{num(c.value)}</b>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section class="fs-col">
        <header class="fs-col-head">
          <h3 class="ar-h">{cat ? catName(cat) : tr("Items", "Objets")}</h3>
          <Pager page={pager.page} pages={pager.pages} go={pager.go} />
        </header>
        {items.length ? (
          <ul class="fs-grid stash" {...pager.list}>
            {pager.items.map((i) => (
              <li key={i.id} class="ar-panel fs-item">
                <ItemImg item={i} qty={i.qty} />
                <div class="fs-item-main">
                  <strong class="fs-name">{itemName(i)}</strong>
                  <small class="fs-muted">{catName(i.cat)}</small>
                </div>
                {i.value > 0 && (
                  <div class="fs-item-side">
                    <strong class="fs-value">{num(i.value)}</strong>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>{tr("Nothing in this category.", "Rien dans cette catégorie.")}</Empty>
        )}
      </section>

      <section class="ar-panel fs-loadout">
        <h3 class="ar-h">{tr("Loadout", "Équipement")}</h3>
        {st.loadout.length ? (
          st.loadout.map((l) => (
            <div key={l.slot} class={`fs-slot ${l.slot}`}>
              <small>{SLOTS[l.slot]()}</small>
              <ul>
                {l.items.slice(0, 6).map((i, k) => (
                  <li key={`${i.id}:${k}`} title={itemName(i)}>
                    <ItemImg item={i} qty={i.qty} small />
                  </li>
                ))}
              </ul>
            </div>
          ))
        ) : (
          <Empty>{tr("Nothing equipped.", "Rien d'équipé.")}</Empty>
        )}
      </section>
    </div>
  );
}
