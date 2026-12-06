// Needed items: what quests, workshop upgrades and projects still ask for, minus the stash and loadout.
// Filters All / Quests / Workshop / Projects, four sorts, and a collapsed "Fully owned" section.
import { tr } from "../../../apps/widget/src/i18n.ts";
import { sortNeeded, type NeedSort as Sort } from "../compute.ts";
import { num, txt } from "../store.ts";
import type { FlareState, NeededItem, NeedReason } from "../types.ts";
import { Bar, Chip, Empty, ItemImg, itemName, useKept } from "./parts.tsx";

type Filter = "all" | NeedReason["kind"];

const FILTERS: { id: Filter; label: () => string }[] = [
  { id: "all", label: () => tr("All", "Tout") },
  { id: "quest", label: () => tr("Quests", "Quêtes") },
  { id: "workshop", label: () => tr("Workshop", "Atelier") },
  { id: "project", label: () => tr("Projects", "Projets") },
];
const SORTS: { id: Sort; label: () => string }[] = [
  { id: "soonest", label: () => tr("Soonest needed", "Requis bientôt") },
  { id: "most", label: () => tr("Most to find", "Le plus à trouver") },
  { id: "name", label: () => tr("Name", "Nom") },
  { id: "rarity", label: () => tr("Rarity", "Rareté") },
];
const KIND: Record<NeedReason["kind"], () => string> = {
  quest: () => tr("Quest", "Quête"),
  workshop: () => tr("Workshop", "Atelier"),
  project: () => tr("Project", "Projet"),
};
/** Reason chips shown on a card before "+N" (the nearest needs: compute.ts sorts them by step). */
const MAX_REASONS = 3;

function NeedCard({ n, filter }: { n: NeededItem; filter: Filter }) {
  const reasons = filter === "all" ? n.reasons : n.reasons.filter((r) => r.kind === filter);
  const done = n.have >= n.need;
  return (
    <li class={`fs-card fs-need${done ? " done" : ""}`}>
      <ItemImg item={n} />
      <div class="fs-need-main">
        <strong class="fs-name">{itemName(n)}</strong>
        <div class="fs-owned">
          <span>
            <b class={done ? "green" : n.have === 0 ? "red" : ""}>{num(n.have)}</b> / {num(n.need)} {tr("owned", n.have > 1 ? "possédés" : "possédé")}
          </span>
          <Bar value={n.have} max={n.need} ok={done} />
        </div>
        <div class="fs-reasons">
          {reasons.slice(0, MAX_REASONS).map((r, i) => (
            <span key={i} class={`fs-reason ${r.kind}`}>
              {KIND[r.kind]()} · {txt(r.label)} <em>×{num(r.qty)}</em>
            </span>
          ))}
          {reasons.length > MAX_REASONS && <span class="fs-reason more">+{reasons.length - MAX_REASONS}</span>}
        </div>
      </div>
    </li>
  );
}

export function Needed({ s }: { s: FlareState }) {
  const [filter, setFilter] = useKept<Filter>("need-filter", "all");
  const [sort, setSort] = useKept<Sort>("need-sort", "soonest");
  const [openOwned, setOpenOwned] = useKept("need-owned", false);

  const match = (n: NeededItem) => filter === "all" || n.reasons.some((r) => r.kind === filter);
  const count = (f: Filter) => s.needed.filter((n) => f === "all" || n.reasons.some((r) => r.kind === f)).length;
  const list = sortNeeded(s.needed.filter(match), sort, itemName);
  const owned = sortNeeded(s.owned.filter(match), "name", itemName);

  return (
    <div class="fs-page">
      <div class="fs-tools">
        <div class="fs-chips">
          {FILTERS.map((f) => (
            <Chip key={f.id} on={filter === f.id} count={count(f.id)} onPress={() => setFilter(f.id)}>
              {f.label()}
            </Chip>
          ))}
        </div>
        <div class="fs-chips fs-sorts">
          <span class="fs-label">{tr("Sort", "Tri")}</span>
          {SORTS.map((o) => (
            <Chip key={o.id} on={sort === o.id} onPress={() => setSort(o.id)}>
              {o.label()}
            </Chip>
          ))}
        </div>
      </div>

      <div class="fs-scroll">
        {list.length ? (
          <ul class="fs-grid">
            {list.map((n) => (
              <NeedCard key={n.id} n={n} filter={filter} />
            ))}
          </ul>
        ) : (
          <Empty>
            {s.needed.length
              ? tr("Nothing left to find here.", "Plus rien à trouver ici.")
              : tr("Nothing left to find: your stash covers every quest, upgrade and project.", "Plus rien à trouver : ton coffre couvre toutes les quêtes, améliorations et projets.")}
          </Empty>
        )}

        {owned.length > 0 && (
          <section class="fs-owned-sec">
            <button class={`fs-fold${openOwned ? " open" : ""}`} aria-expanded={openOwned} onClick={() => setOpenOwned(!openOwned)}>
              <span class="fs-caret" aria-hidden="true" />
              {tr("Fully owned", "Déjà possédés")}
              <em>{num(owned.length)}</em>
            </button>
            {openOwned && (
              <ul class="fs-grid">
                {owned.map((n) => (
                  <NeedCard key={n.id} n={n} filter={filter} />
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
