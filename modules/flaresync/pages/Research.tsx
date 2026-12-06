// Research: the Research Station's entries (weapon perks, blueprints, outpost designs) in pages, filtered by kind and
// by state (can be researched, waiting for its task, done), and the one touched as a cream card: its level, points,
// the items it costs against the stash, the task it waits for. ArcTracker does not tell the research points, nor
// what the in-game overlay tracks; designs' state is not told either.
import { tr } from "../../../apps/widget/src/i18n.ts";
import { num, txt } from "../store.ts";
import type { FlareState, ResearchRow } from "../types.ts";
import { Chip, Empty, ItemImg, itemName, Pager, useKept, usePager } from "./parts.tsx";

type Kind = "all" | ResearchRow["kind"];
type State = "all" | "available" | "task" | "done";

const KINDS: { id: Kind; label: () => string }[] = [
  { id: "all", label: () => tr("All", "Tout") },
  { id: "perk", label: () => tr("Weapon perks", "Atouts d'armes") },
  { id: "blueprint", label: () => tr("Blueprints", "Plans") },
  { id: "design", label: () => tr("Designs", "Conceptions") },
];
const STATES: { id: State; label: () => string }[] = [
  { id: "all", label: () => tr("Any state", "Tous états") },
  { id: "available", label: () => tr("Available", "Disponible") },
  { id: "task", label: () => tr("Needs a task", "Nécessite une tâche") },
  { id: "done", label: () => tr("Researched", "Recherché") },
];
const STATE_TAG: Record<ResearchRow["state"], [() => string, string]> = {
  available: [() => tr("Available", "Disponible"), "keep"],
  task: [() => tr("Needs a task", "Nécessite une tâche"), "dark"],
  done: [() => tr("Researched", "Recherché"), "green"],
  unknown: [() => tr("Not told", "Non indiqué"), "dark"],
};
const KIND_NAME: Record<ResearchRow["kind"], () => string> = {
  perk: () => tr("Weapon perk", "Atout d'arme"),
  blueprint: () => tr("Blueprint", "Plan"),
  design: () => tr("Outpost design", "Conception d'avant-poste"),
};

export const StateTag = ({ r }: { r: ResearchRow }) => {
  const [label, cls] = STATE_TAG[r.state];
  return <span class={`ar-tag ${cls}`}>{label()}</span>;
};

function Detail({ r }: { r: ResearchRow }) {
  return (
    <article class="ar-card fs-cream fs-research-detail">
      <div class="ar-card-top">
        <StateTag r={r} />
        <span class="fs-cream-when">{tr(`Level ${r.level} · ${num(r.points)} pts`, `Niveau ${r.level} · ${num(r.points)} pts`)}</span>
      </div>
      <div class="fs-cream-body">
        <small class="ar-card-kicker">{KIND_NAME[r.kind]()}</small>
        <h2>{itemName(r)}</h2>
        {r.task && (
          <p class={`fs-task${r.state === "task" ? "" : " done"}`}>
            <span class="fs-check" aria-hidden="true" />
            <span>
              <strong>{txt(r.task)}</strong>
              {r.taskGoal && <small>{txt(r.taskGoal)}</small>}
            </span>
          </p>
        )}
        <header class="fs-cream-head">
          <h3>{tr("Cost", "Coût")}</h3>
        </header>
        {r.cost.length ? (
          <ul class="fs-phase-items">
            {r.cost.map((c) => (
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

export function Research({ s }: { s: FlareState }) {
  const rows = s.research ?? [];
  const [kind, setKind] = useKept<Kind>("research-kind", "all");
  const [state, setState] = useKept<State>("research-state", "all");
  const [picked, pick] = useKept<string | undefined>("research-open", undefined);
  const ofKind = rows.filter((r) => kind === "all" || r.kind === kind);
  const list = ofKind.filter((r) => state === "all" || r.state === state);
  const pager = usePager(list, "research", `${kind}:${state}`);
  const sel = list.find((r) => r.id === picked) ?? list[0];
  // A state no entry of this kind has (designs are never told) is left out.
  const states = STATES.filter((x) => x.id === "all" || ofKind.some((r) => r.state === x.id));

  if (!rows.length)
    return (
      <section class="ar-panel fs-page-empty">
        <h3 class="ar-h">{tr("Research", "Recherche")}</h3>
        <Empty>{tr("ArcTracker lists no research yet.", "ArcTracker n'indique encore aucune recherche.")}</Empty>
      </section>
    );

  return (
    <div class="fs-quests">
      <div class="fs-page">
        <div class="fs-tools">
          <div class="fs-chips">
            {KINDS.map((k) => (
              <Chip key={k.id} on={kind === k.id} count={k.id === "all" ? rows.length : rows.filter((r) => r.kind === k.id).length} onPress={() => setKind(k.id)}>
                {k.label()}
              </Chip>
            ))}
          </div>
          <Pager page={pager.page} pages={pager.pages} go={pager.go} />
        </div>
        <div class="fs-tools">
          <div class="fs-chips">
            {states.map((x) => (
              <Chip key={x.id} on={state === x.id} count={x.id === "all" ? ofKind.length : ofKind.filter((r) => r.state === x.id).length} onPress={() => setState(x.id)}>
                {x.label()}
              </Chip>
            ))}
          </div>
        </div>
        {list.length ? (
          <ul class="fs-grid research" {...pager.list}>
            {pager.items.map((r) => (
              <li key={r.id}>
                <button class={`ar-panel fs-item fs-research ${r.state}${r.id === sel?.id ? " on" : ""}`} onClick={() => pick(r.id)}>
                  <ItemImg item={r} />
                  <span class="fs-item-main">
                    <strong class="fs-name">{itemName(r)}</strong>
                    <small>{`${KIND_NAME[r.kind]()} · ${tr(`level ${r.level}`, `niveau ${r.level}`)}`}</small>
                  </span>
                  <span class="fs-item-side">
                    <StateTag r={r} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>{tr("Nothing in this filter.", "Rien dans ce filtre.")}</Empty>
        )}
      </div>
      {sel ? <Detail r={sel} /> : <div />}
    </div>
  );
}
