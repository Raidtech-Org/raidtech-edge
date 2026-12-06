// Sell or recycle: every stash item with its verdict and why ("Sell · sells for 5 500; its materials are worth
// 2 750"), the stack's value, and "Keep · needed for …" for what quests, the workshop or projects still ask for.
import { tr } from "../../../apps/widget/src/i18n.ts";
import { num, txt } from "../store.ts";
import type { FlareState, NeedReason, Verdict } from "../types.ts";
import { Chip, Empty, has, ItemImg, itemName, Pager, useKept, usePager } from "./parts.tsx";

type Filter = "all" | Verdict["kind"];

const FILTERS: { id: Filter; label: () => string }[] = [
  { id: "all", label: () => tr("All", "Tout") },
  { id: "sell", label: () => tr("Sell", "Vendre") },
  { id: "recycle", label: () => tr("Recycle", "Recycler") },
  { id: "keep", label: () => tr("Keep", "Garder") },
];
const VERDICT: Record<Verdict["kind"], () => string> = {
  sell: () => tr("Sell", "Vendre"),
  recycle: () => tr("Recycle", "Recycler"),
  keep: () => tr("Keep", "Garder"),
};
/** RaiderFlare's tag colors: sell green, recycle orange, keep yellow-dark. */
const TAG: Record<Verdict["kind"], string> = { sell: "green", recycle: "orange", keep: "keep" };
/** Needs named in a "Keep" line before "…". */
const MAX_NEEDS = 2;

function reason(v: Verdict, needs: NeedReason[] | undefined): string {
  const sell = num(v.sell);
  const mats = num(v.materials);
  switch (v.kind) {
    case "keep": {
      const labels = [...new Set((needs ?? []).map((r) => txt(r.label)).filter(Boolean))];
      const list = labels.slice(0, MAX_NEEDS).join(", ") + (labels.length > MAX_NEEDS ? " …" : "");
      const why = labels.length ? tr(`needed for ${list}`, `requis pour ${list}`) : tr("still needed", "encore requis");
      // Beyond every remaining need: those can go.
      return v.spare ? why + tr(`; ${num(v.spare)} spare`, ` ; ${num(v.spare)} en trop`) : why;
    }
    case "sell":
      return v.materials > 0
        ? tr(`sells for ${sell}; its materials are worth ${mats}`, `se vend ${sell} ; ses matériaux valent ${mats}`)
        : tr(`sells for ${sell}; recycling gives nothing of value`, `se vend ${sell} ; le recyclage ne rapporte rien`);
    case "recycle":
      if (v.sell <= 0) return tr(`its materials are worth ${mats}; it does not sell`, `ses matériaux valent ${mats} ; ne se vend pas`);
      return tr(`its materials are worth ${mats}; sells for only ${sell}`, `ses matériaux valent ${mats} ; ne se vend que ${sell}`);
  }
}

export function SellRecycle({ s }: { s: FlareState }) {
  const [filter, setFilter] = useKept<Filter>("sell-filter", "all");
  // Kept items are needed ones and fully owned ones still asked for: their reasons come from both lists.
  const needs = new Map([...s.needed, ...s.owned].map((n) => [n.id, n.reasons]));
  const count = (f: Filter) => (f === "all" ? s.verdicts.length : s.verdicts.filter((v) => v.kind === f).length);
  const list = s.verdicts.filter((v) => filter === "all" || v.kind === filter);
  const total = list.reduce((n, v) => n + (has(v.stackValue) ? v.stackValue : 0), 0);
  const pager = usePager(list, "sell", filter);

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
        {list.length > 0 && (
          <span class="fs-total">
            {tr("Worth", "Valeur")} <strong>{num(total)}</strong>
          </span>
        )}
        <Pager page={pager.page} pages={pager.pages} go={pager.go} />
      </div>

      {list.length ? (
        <ul class="fs-grid" {...pager.list}>
          {pager.items.map((v) => (
            <li key={v.id} class={`ar-panel fs-item fs-verdict ${v.kind}`}>
              <ItemImg item={v} qty={v.qty} />
              <div class="fs-item-main">
                <strong class="fs-name">{itemName(v)}</strong>
                <p class="fs-why">
                  <span class={`ar-tag ${TAG[v.kind]}`}>{VERDICT[v.kind]()}</span> {reason(v, needs.get(v.id))}
                </p>
              </div>
              {has(v.stackValue) && v.stackValue > 0 && (
                <div class="fs-item-side">
                  <strong class="fs-value">{num(v.stackValue)}</strong>
                  <small>{v.qty > 1 ? `${num(v.qty)} × ${num(v.kind === "recycle" ? v.materials : v.sell)}` : tr("one", "unité")}</small>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Empty>
          {s.verdicts.length
            ? tr("Nothing in this category.", "Rien dans cette catégorie.")
            : tr("Your stash looks empty, or ArcTracker has not synced it yet.", "Ton coffre semble vide, ou ArcTracker ne l'a pas encore synchronisé.")}
        </Empty>
      )}
    </div>
  );
}
