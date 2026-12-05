// Quests: ready to hand in, in progress (trader, map, steps done/total, XP; steps and rewards when touched),
// and how many are completed.
import { tr } from "../../../apps/widget/src/i18n.ts";
import { mapName, num, txt } from "../store.ts";
import type { FlareState, QuestRow } from "../types.ts";
import { Bar, Empty, ItemImg, itemName, useKept } from "./parts.tsx";

const trader = (t: string) => t.replace(/[_-]+/g, " ").replace(/\b\p{L}/gu, (c) => c.toUpperCase());

function QuestCard({ q, open, onToggle }: { q: QuestRow; open: boolean; onToggle(): void }) {
  const meta = [q.trader ? trader(q.trader) : "", mapName(q.map)].filter(Boolean).join(" · ");
  return (
    <li class={`fs-card fs-quest${q.ready ? " ready" : ""}${open ? " open" : ""}`}>
      <button class="fs-quest-head" aria-expanded={open} onClick={onToggle}>
        <span class="fs-quest-title">
          <strong class="fs-name">{txt(q.name) || q.id}</strong>
          {meta && <small>{meta}</small>}
        </span>
        {q.xp > 0 && <span class="fs-xp">{`+${num(q.xp)} XP`}</span>}
        <span class="fs-caret" aria-hidden="true" />
      </button>
      {q.total > 0 && (
        <div class="fs-owned">
          <span>
            {q.ready ? (
              <b class="green">{tr("Ready to hand in", "Prête à rendre")}</b>
            ) : (
              tr(`${q.done} / ${q.total} steps`, `${q.done} / ${q.total} étapes`)
            )}
          </span>
          <Bar value={q.done} max={q.total} ok={q.ready} />
        </div>
      )}
      {open && (
        <div class="fs-quest-more">
          {q.steps.length > 0 && (
            <ul class="fs-steps-list">
              {q.steps.map((st, i) => (
                <li key={i} class={st.done ? "done" : ""}>
                  <span class="fs-check" aria-hidden="true" />
                  {txt(st.text)}
                </li>
              ))}
            </ul>
          )}
          {q.rewards.length > 0 && (
            <div class="fs-quest-rewards">
              <h4 class="fs-sub">{tr("Rewards", "Récompenses")}</h4>
              <ul class="fs-loot">
                {q.rewards.map((r, i) => (
                  <li key={`${r.id}:${i}`}>
                    <ItemImg item={r} qty={r.qty} small />
                    <span>{itemName(r)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export function Quests({ s }: { s: FlareState }) {
  const [open, setOpen] = useKept<string | undefined>("quest-open", undefined);
  const ready = s.quests.filter((q) => q.ready);
  const doing = s.quests.filter((q) => !q.ready);
  const card = (q: QuestRow) => <QuestCard key={q.id} q={q} open={open === q.id} onToggle={() => setOpen(open === q.id ? undefined : q.id)} />;

  return (
    <div class="fs-quests">
      <section class="fs-col fs-col-ready">
        <header class="fs-col-head">
          <h3 class="fs-title">{tr("Ready to hand in", "Prêtes à rendre")}</h3>
          <em class="fs-count amber">{num(ready.length)}</em>
        </header>
        <div class="fs-scroll">
          {ready.length ? <ul class="fs-list">{ready.map(card)}</ul> : <Empty>{tr("None ready yet.", "Aucune prête pour l'instant.")}</Empty>}
        </div>
      </section>
      <section class="fs-col fs-col-doing">
        <header class="fs-col-head">
          <h3 class="fs-title">{tr("In progress", "En cours")}</h3>
          <em class="fs-count">{num(doing.length)}</em>
          <span class="fs-done-count">{tr(`${num(s.completedQuests)} completed`, `${num(s.completedQuests)} terminées`)}</span>
        </header>
        <div class="fs-scroll">
          {doing.length ? (
            <ul class="fs-grid quests">{doing.map(card)}</ul>
          ) : (
            <Empty>{tr("No quest in progress.", "Aucune quête en cours.")}</Empty>
          )}
        </div>
      </section>
    </div>
  );
}
