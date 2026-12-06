// Needed items: what open quests, workshop upgrades, projects and the research one can start still ask for, minus the
// stash and loadout, in pages (plus the items tracked in ARC Tracker's overlay). Filters All / Tracked / Quests / Workshop / Projects / Research / Fully owned, one sort button that
// cycles its four orders, and "Where to find": the ARC that drops each item, the kinds of places it lies in, traders.
import { tr } from "../../../apps/widget/src/i18n.ts";
import { sortNeeded, type NeedSort as Sort } from "../compute.ts";
import { num, txt } from "../store.ts";
import type { FlareState, ItemWhere, NeededItem, NeedReason } from "../types.ts";
import { Bar, Chip, Empty, ItemImg, itemName, Pager, useKept, usePager } from "./parts.tsx";

type Filter = "all" | NeedReason["kind"] | "owned";

const FILTERS: { id: Exclude<Filter, "owned">; label: () => string }[] = [
  { id: "all", label: () => tr("All", "Tout") },
  { id: "tracked", label: () => tr("Tracked", "Suivis") },
  { id: "quest", label: () => tr("Quests", "Quêtes") },
  { id: "workshop", label: () => tr("Workshop", "Atelier") },
  { id: "project", label: () => tr("Projects", "Projets") },
  { id: "research", label: () => tr("Research", "Recherche") },
];
const SORTS: { id: Sort; label: () => string }[] = [
  { id: "soonest", label: () => tr("Soonest needed", "Requis bientôt") },
  { id: "most", label: () => tr("Most to find", "Le plus à trouver") },
  { id: "name", label: () => tr("Name", "Nom") },
  { id: "rarity", label: () => tr("Rarity", "Rareté") },
];
const KIND: Record<NeedReason["kind"], () => string> = {
  tracked: () => tr("Tracked", "Suivi"),
  quest: () => tr("Quest", "Quête"),
  workshop: () => tr("Workshop", "Atelier"),
  project: () => tr("Project", "Projet"),
  research: () => tr("Research", "Recherche"),
};
/** ArcTracker's kinds of places, in the Edge's language. */
const ZONES: Record<string, () => string> = {
  arc: () => tr("ARC", "ARC"),
  electrical: () => tr("Electrical", "Électrique"),
  mechanical: () => tr("Mechanical", "Mécanique"),
  nature: () => tr("Nature", "Nature"),
  residential: () => tr("Residential", "Résidentiel"),
  medical: () => tr("Medical", "Médical"),
  technological: () => tr("Technological", "Technologique"),
  commercial: () => tr("Commercial", "Commercial"),
  "old world": () => tr("Old World", "Ancien monde"),
  security: () => tr("Security", "Sécurité"),
  exodus: () => tr("Exodus", "Exodus"),
  industrial: () => tr("Industrial", "Industriel"),
  raider: () => tr("Raiders", "Raiders"),
};
export const zoneName = (z: string) => ZONES[z.toLowerCase()]?.() ?? z;

/** Where to look for it: "ARC · Queen", "Industrial, Mechanical", "Celeste". Nothing known: a short line says so. */
function Where({ w }: { w: ItemWhere | undefined }) {
  if (!w) return <span class="fs-where none">{tr("ArcTracker does not say where", "ArcTracker ne dit pas où")}</span>;
  // "ARC" among the places: dropped by ARC in general (a named one, when known, is shown instead).
  const anyArc = !w.enemy && !!w.zones?.some((z) => /^arc$/i.test(z));
  const zones = w.zones?.filter((z) => !/^arc$/i.test(z)) ?? [];
  return (
    <span class="fs-where">
      {(w.enemy || anyArc) && (
        <span class="fs-src enemy">
          <i>ARC</i>
          {w.enemy ? txt(w.enemy) : tr("any ARC", "tous les ARC")}
        </span>
      )}
      {zones.length > 0 && (
        <span class="fs-src zone">
          <i>{tr("Zones", "Zones")}</i>
          {zones.map(zoneName).join(", ")}
        </span>
      )}
      {w.vendors && (
        <span class="fs-src vendor">
          <i>{tr("Trader", "Marchand")}</i>
          {[...new Set(w.vendors.map((v) => v.trader))].join(", ")}
        </span>
      )}
    </span>
  );
}
/** Reasons named on a card before "+N" (the nearest need: compute.ts sorts them by step); one, so its name reads in full. */
const MAX_REASONS = 1;

function NeedCard({ n, filter, where }: { n: NeededItem; filter: Filter; where: boolean }) {
  const reasons = filter === "all" || filter === "owned" ? n.reasons : n.reasons.filter((r) => r.kind === filter);
  const done = n.have >= n.need;
  return (
    <li class={`ar-panel fs-item fs-need${done ? " done" : ""}`}>
      <ItemImg item={n} />
      <div class="fs-item-main">
        <strong class="fs-name">{itemName(n)}</strong>
        {where ? (
          <Where w={n.where} />
        ) : (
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
        )}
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
  const [where, setWhere] = useKept("need-where", false);

  const match = (f: Filter) => (n: NeededItem) => f === "all" || f === "owned" || n.reasons.some((r) => r.kind === f);
  const list = filter === "owned" ? sortNeeded(s.owned, "name", itemName) : sortNeeded(s.needed.filter(match(filter)), sort, itemName);
  const pager = usePager(list, "needed", `${filter}:${sort}`);
  const sortAt = SORTS.findIndex((o) => o.id === sort);
  // Items tracked in ARC Tracker add a filter: the row gets tighter to keep every filter on screen.
  const tracked = filter === "tracked" || s.needed.some(match("tracked"));

  return (
    <div class="fs-page">
      <div class={`fs-tools${tracked ? " many" : ""}`}>
        <div class={`fs-chips${tracked ? " many" : ""}`}>
          {FILTERS.filter((f) => f.id !== "tracked" || tracked).map((f) => (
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
        <Chip on={where} onPress={() => setWhere(!where)}>
          {tr("Where to find", "Où chercher")}
        </Chip>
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
            <NeedCard key={n.id} n={n} filter={filter} where={where} />
          ))}
        </ul>
      ) : (
        <Empty>
          {s.needed.length
            ? tr("Nothing left to find here.", "Plus rien à trouver ici.")
            : tr("Nothing left to find: your stash covers every quest, upgrade, project and research.", "Plus rien à trouver : ta réserve couvre toutes les quêtes, améliorations, projets et recherches.")}
        </Empty>
      )}
    </div>
  );
}
