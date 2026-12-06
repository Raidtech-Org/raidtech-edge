// Quests: the quests in pages (ready to hand in first), filters All / Ready / In progress / Research tasks (the
// Research Station's conditions for weapon perks), and the one touched as a
// cream card, as RaiderFlare's destination card: trader, map, steps, rewards, XP.
import { HUB_HTTP } from "../../../apps/widget/src/hub.ts";
import { tr } from "../../../apps/widget/src/i18n.ts";
import { mapName, num, txt } from "../store.ts";
import { FLARE_ID, type FlareState, type QuestRow } from "../types.ts";
import { Bar, Chip, Empty, ItemImg, itemName, Pager, useKept, usePager } from "./parts.tsx";

type Filter = "all" | "ready" | "doing" | "tasks";

const trader = (t: string) => t.replace(/[_-]+/g, " ").replace(/\b\p{L}/gu, (c) => c.toUpperCase());

/** Traders with a portrait (art/trader, the game's own). */
const PORTRAITS = new Set(["apollo", "bilguun", "celeste", "ermal", "lance", "shani", "tianwen"]);
function portrait(q: QuestRow) {
  const key = q.trader.toLowerCase().replace(/[^a-z]/g, "");
  return !q.research && PORTRAITS.has(key) ? `${HUB_HTTP}/m/${FLARE_ID}/art/trader/${key}.png` : undefined;
}
const Portrait = ({ q, big }: { q: QuestRow; big?: boolean }) => {
  const src = portrait(q);
  return src ? <img class={`fs-trader${big ? " big" : ""}`} src={src} alt={trader(q.trader)} draggable={false} /> : null;
};
const meta = (q: QuestRow) =>
  [q.research ? tr("Research Station", "Station de recherche") : q.trader ? trader(q.trader) : "", mapName(q.map)].filter(Boolean).join(" · ");

function Detail({ q }: { q: QuestRow }) {
  return (
    <article class="ar-card fs-cream fs-quest-detail">
      <div class="ar-card-top">
        {q.ready ? (
          <span class="ar-tag green">{tr("Ready to hand in", "Prête à rendre")}</span>
        ) : q.research ? (
          <span class="ar-tag dark">{tr("Research task", "Tâche de recherche")}</span>
        ) : (
          <span class="ar-tag dark">{tr("In progress", "En cours")}</span>
        )}
        {q.xp > 0 && <span class="fs-cream-when">{`+${num(q.xp)} XP`}</span>}
      </div>
      <div class="fs-cream-body">
        <div class="fs-quest-head">
          <Portrait q={q} big />
          <div>
            {meta(q) && <small class="ar-card-kicker">{meta(q)}</small>}
            <h2>{txt(q.name) || q.id}</h2>
          </div>
        </div>
        {q.steps.length > 0 && (
          <ul class="fs-steps-list">
            {q.steps.map((st, i) => (
              <li key={i} class={st.done ? "done" : ""}>
                <span class="fs-check" aria-hidden="true" />
                <span>{txt(st.text)}</span>
              </li>
            ))}
          </ul>
        )}
        {q.rewards.length > 0 && (
          <>
            <header class="fs-cream-head">
              <h3>{tr("Rewards", "Récompenses")}</h3>
            </header>
            <ul class="fs-rewards">
              {q.rewards.map((r, i) => (
                <li key={`${r.id}:${i}`}>
                  <ItemImg item={r} qty={r.qty} small />
                  <span>{itemName(r)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </article>
  );
}

export function Quests({ s }: { s: FlareState }) {
  const [filter, setFilter] = useKept<Filter>("quest-filter", "all");
  const [picked, pick] = useKept<string | undefined>("quest-open", undefined);
  const ready = s.quests.filter((q) => q.ready);
  const doing = s.quests.filter((q) => !q.ready && !q.research);
  const tasks = s.quests.filter((q) => !q.ready && q.research);
  const list = filter === "ready" ? ready : filter === "doing" ? doing : filter === "tasks" ? tasks : [...ready, ...doing, ...tasks];
  const pager = usePager(list, "quests", filter);
  const sel = list.find((q) => q.id === picked) ?? list[0];

  return (
    <div class="fs-quests">
      <div class="fs-page">
        <div class="fs-tools">
          <div class="fs-chips">
            <Chip on={filter === "all"} count={s.quests.length} onPress={() => setFilter("all")}>
              {tr("All", "Toutes")}
            </Chip>
            <Chip on={filter === "ready"} count={ready.length} onPress={() => setFilter("ready")}>
              {tr("Ready to hand in", "Prêtes à rendre")}
            </Chip>
            <Chip on={filter === "doing"} count={doing.length} onPress={() => setFilter("doing")}>
              {tr("In progress", "En cours")}
            </Chip>
            {tasks.length > 0 && (
              <Chip on={filter === "tasks"} count={tasks.length} onPress={() => setFilter("tasks")}>
                {tr("Research tasks", "Tâches de recherche")}
              </Chip>
            )}
          </div>
          <span class="fs-total">{tr(`${num(s.completedQuests)} completed`, `${num(s.completedQuests)} terminées`)}</span>
          <Pager page={pager.page} pages={pager.pages} go={pager.go} />
        </div>
        {list.length ? (
          <ul class="fs-grid quests" {...pager.list}>
            {pager.items.map((q) => (
              <li key={q.id}>
                <button class={`ar-panel fs-quest${q.ready ? " ready" : ""}${q.research ? " task" : ""}${q.id === sel?.id ? " on" : ""}`} onClick={() => pick(q.id)}>
                  <Portrait q={q} />
                  <span class="fs-quest-title">
                    <strong class="fs-name">{txt(q.name) || q.id}</strong>
                    <small>{meta(q)}</small>
                  </span>
                  <span class="fs-quest-side">
                    {q.ready ? (
                      <span class="ar-tag green">{tr("Ready", "Prête")}</span>
                    ) : q.total > 0 ? (
                      <span class="fs-have">
                        <b>{q.done}</b>/{q.total}
                      </span>
                    ) : null}
                    {q.total > 0 && <Bar value={q.done} max={q.total} ok={q.ready} />}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>{filter === "ready" ? tr("None ready yet.", "Aucune prête pour l'instant.") : tr("No quest in progress.", "Aucune quête en cours.")}</Empty>
        )}
      </div>
      {sel ? <Detail q={sel} /> : <div />}
    </div>
  );
}
