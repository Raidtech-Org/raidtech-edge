// Needed items: what quests, workshop upgrades and projects still ask for, minus the stash and loadout.
// Filters All / Quests / Workshop / Projects, four sorts, and a collapsed "Fully owned" section.
import { tr } from "../../../apps/widget/src/i18n.ts";
import { num, txt } from "../store.ts";
import type { FlareState, NeededItem, NeedReason } from "../types.ts";
import { Bar, Chip, Empty, ItemImg, itemName, rarityRank, useKept } from "./parts.tsx";

type Filter = "all" | NeedReason["kind"];
type Sort = "soonest" | "most" | "name" | "rarity";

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
/** Quests come first, then the workshop, then projects. */
const KIND_RANK: Record<NeedReason["kind"], number> = { quest: 0, workshop: 1, project: 2 };
/** Reason chips shown on a card before "+N". */
const MAX_REASONS = 3;

const missing = (n: NeededItem) => Math.max(0, n.need - n.have);
const soonest = (n: NeededItem) => Math.min(...n.reasons.map((r) => KIND_RANK[r.kind]), 9);

function sorter(sort: Sort): (a: NeededItem, b: NeededItem) => number {
  const byName = (a: NeededItem, b: NeededItem) => itemName(a).localeCompare(itemName(b));
  switch (sort) {
    // Soonest: what a quest asks for, then the workshop, then projects; within each, the closest to done.
    case "soonest":
      return (a, b) => soonest(a) - soonest(b) || missing(a) - missing(b) || byName(a, b);
    case "most":
      return (a, b) => missing(b) - missing(a) || byName(a, b);
    case "name":
      return byName;
    case "rarity":
      return (a, b) => rarityRank(b.rarity) - rarityRank(a.rarity) || byName(a, b);
  }
}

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
  const list = s.needed.filter(match).sort(sorter(sort));
  const owned = s.owned.filter(match).sort(sorter("name"));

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
