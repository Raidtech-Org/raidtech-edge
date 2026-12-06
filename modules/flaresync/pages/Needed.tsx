// Needed items: what quests, workshop upgrades and projects still ask for, minus the stash and loadout, in pages.
// Filters All / Quests / Workshop / Projects / Fully owned, and one sort button that cycles its four orders.
import { tr } from "../../../apps/widget/src/i18n.ts";
import { sortNeeded, type NeedSort as Sort } from "../compute.ts";
import { num, txt } from "../store.ts";
import type { FlareState, NeededItem, NeedReason } from "../types.ts";
import { Bar, Chip, Empty, ItemImg, itemName, Pager, useKept, usePager } from "./parts.tsx";

type Filter = "all" | NeedReason["kind"] | "owned";

const FILTERS: { id: Exclude<Filter, "owned">; label: () => string }[] = [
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
/** Reasons named on a card before "+N" (the nearest need: compute.ts sorts them by step); one, so its name reads in full. */
const MAX_REASONS = 1;

function NeedCard({ n, filter }: { n: NeededItem; filter: Filter }) {
  const reasons = filter === "all" || filter === "owned" ? n.reasons : n.reasons.filter((r) => r.kind === filter);
  const done = n.have >= n.need;
  return (
    <li class={`ar-panel fs-item fs-need${done ? " done" : ""}`}>
      <ItemImg item={n} />
      <div class="fs-item-main">
        <strong class="fs-name">{itemName(n)}</strong>
        <div class="fs-reasons">
          {reasons.slice(0, MAX_REASONS).map((r, i) => (
            <span key={i} class={`fs-reason ${r.kind}`}>
              <i>{KIND[r.kind]()}</i>
              <span>{txt(r.label)}</span>
              <em>×{num(r.qty)}</em>
            </span>
          ))}
          {reasons.length > MAX_REASONS && <span class="fs-reason more">+{reasons.length - MAX_REASONS}</span>}
        </div>
      </div>
      <div class="fs-item-side">
        <span class="fs-have">
          <b class={done ? "pos" : n.have === 0 ? "neg" : ""}>{num(n.have)}</b>/{num(n.need)}
        </span>
        <Bar value={n.have} max={n.need} ok={done} />
      </div>
    </li>
  );
}

export function Needed({ s }: { s: FlareState }) {
  const [filter, setFilter] = useKept<Filter>("need-filter", "all");
  const [sort, setSort] = useKept<Sort>("need-sort", "soonest");

  const match = (f: Filter) => (n: NeededItem) => f === "all" || f === "owned" || n.reasons.some((r) => r.kind === f);
  const list = filter === "owned" ? sortNeeded(s.owned, "name", itemName) : sortNeeded(s.needed.filter(match(filter)), sort, itemName);
  const pager = usePager(list, "needed", `${filter}:${sort}`);
  const sortAt = SORTS.findIndex((o) => o.id === sort);

  return (
    <div class="fs-page">
      <div class="fs-tools">
        <div class="fs-chips">
          {FILTERS.map((f) => (
            <Chip key={f.id} on={filter === f.id} count={s.needed.filter(match(f.id)).length} onPress={() => setFilter(f.id)}>
              {f.label()}
            </Chip>
          ))}
          {s.owned.length > 0 && (
            <Chip on={filter === "owned"} count={s.owned.length} onPress={() => setFilter("owned")}>
              {tr("Fully owned", "Déjà possédés")}
            </Chip>
          )}
        </div>
        {filter !== "owned" && (
          <button class="fs-chip fs-sort" onClick={() => setSort(SORTS[(sortAt + 1) % SORTS.length]!.id)}>
            <span class="fs-label">{tr("Sort", "Tri")}</span>
            {SORTS[sortAt]?.label()}
          </button>
        )}
        <Pager page={pager.page} pages={pager.pages} go={pager.go} />
      </div>

      {list.length ? (
        <ul class="fs-grid" {...pager.list}>
          {pager.items.map((n) => (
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
    </div>
  );
}
