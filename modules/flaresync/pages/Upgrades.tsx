// Upgrades: the items owned that upgrade (a weapon I into II…), ready ones first, in pages; the one touched as a
// cream card with what the upgrade costs against the stash, and the items it asks to own first.
import { tr } from "../../../apps/widget/src/i18n.ts";
import { num } from "../store.ts";
import type { FlareState, UpgradeRow } from "../types.ts";
import { Chip, Empty, ItemImg, itemName, Pager, useKept, usePager } from "./parts.tsx";

type Filter = "all" | "ready";
const keyOf = (u: UpgradeRow) => `${u.from.id}>${u.to.id}`;

const Ready = ({ u }: { u: UpgradeRow }) =>
  u.ready ? <span class="ar-tag green">{tr("Ready", "Prête")}</span> : <span class="ar-tag dark">{tr("Missing items", "Il manque des objets")}</span>;

function Detail({ u }: { u: UpgradeRow }) {
  return (
    <article class="ar-card fs-cream fs-research-detail">
      <div class="ar-card-top">
        <Ready u={u} />
        <span class="fs-cream-when">{tr(`${num(u.owned)} owned`, `${num(u.owned)} possédé${u.owned > 1 ? "s" : ""}`)}</span>
      </div>
      <div class="fs-cream-body">
        <small class="ar-card-kicker">{itemName(u.from)}</small>
        <h2>{itemName(u.to)}</h2>
        {u.requires && (
          <p class="fs-task">
            <span class="fs-check" aria-hidden="true" />
            <span>
              <strong>{tr("Needs first", "Nécessite d'abord")}</strong>
              <small>{u.requires.map(itemName).join(", ")}</small>
            </span>
          </p>
        )}
        <header class="fs-cream-head">
          <h3>{tr("Cost", "Coût")}</h3>
        </header>
        {u.cost.length ? (
          <ul class="fs-phase-items">
            {u.cost.map((c) => (
              <li key={c.id} class={c.have >= c.qty ? "done" : ""}>
                <ItemImg item={c} small />
                <span class="fs-phase-name">{itemName(c)}</span>
                <span class="fs-phase-nums">
                  <span>
                    <b class={c.have >= c.qty ? "pos" : c.have === 0 ? "neg" : ""}>{num(c.have)}</b>/{num(c.qty)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>{tr("No item to give.", "Aucun objet à donner.")}</Empty>
        )}
      </div>
    </article>
  );
}

export function Upgrades({ s }: { s: FlareState }) {
  const rows = s.upgrades ?? [];
  const [filter, setFilter] = useKept<Filter>("upgrades-filter", "all");
  const [picked, pick] = useKept<string | undefined>("upgrades-open", undefined);
  const list = rows.filter((u) => filter === "all" || u.ready);
  const pager = usePager(list, "upgrades", filter);
  const sel = list.find((u) => keyOf(u) === picked) ?? list[0];
  const ready = rows.filter((u) => u.ready).length;

  if (!rows.length)
    return (
      <section class="ar-panel fs-page-empty">
        <h3 class="ar-h">{tr("Upgrades", "Améliorations")}</h3>
        <Empty>{tr("Nothing you own can be upgraded.", "Rien de ce que tu possèdes ne peut être amélioré.")}</Empty>
      </section>
    );

  return (
    <div class="fs-quests">
      <div class="fs-page">
        <div class="fs-tools">
          <div class="fs-chips">
            <Chip on={filter === "all"} count={rows.length} onPress={() => setFilter("all")}>
              {tr("All", "Tout")}
            </Chip>
            <Chip on={filter === "ready"} count={ready} onPress={() => setFilter("ready")}>
              {tr("Ready", "Prêtes")}
            </Chip>
          </div>
          <Pager page={pager.page} pages={pager.pages} go={pager.go} />
        </div>
        {list.length ? (
          <ul class="fs-grid research" {...pager.list}>
            {pager.items.map((u) => {
              const k = keyOf(u);
              return (
                <li key={k}>
                  <button class={`ar-panel fs-item fs-research${u.ready ? " available" : ""}${k === (sel && keyOf(sel)) ? " on" : ""}`} onClick={() => pick(k)}>
                    <ItemImg item={u.from} qty={u.owned} />
                    <span class="fs-item-main">
                      <strong class="fs-name">{itemName(u.to)}</strong>
                      <small>{tr(`from ${itemName(u.from)}`, `depuis ${itemName(u.from)}`)}</small>
                    </span>
                    <span class="fs-item-side">
                      <Ready u={u} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>{tr("No upgrade is ready yet.", "Aucune amélioration n'est encore prête.")}</Empty>
        )}
      </div>
      {sel ? <Detail u={sel} /> : <div />}
    </div>
  );
}
