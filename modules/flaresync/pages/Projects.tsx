// Projects: the projects running now (a chip each when there are several), their phases on the left (done, under
// way, to come), and the phase touched as a cream card: each item asked, what is handed in, what the stash holds, and
// the phase's rewards.
import { tr } from "../../../apps/widget/src/i18n.ts";
import { num, txt } from "../store.ts";
import type { FlareState, ProjectPhase, ProjectRow } from "../types.ts";
import { Bar, Chip, Empty, ItemImg, itemName, Pager, useKept, usePager } from "./parts.tsx";

const phaseName = (ph: ProjectPhase) => (ph.name ? txt(ph.name) : tr(`Phase ${ph.phase}`, `Phase ${ph.phase}`));
/** Items of the phase handed in, as a share. */
const handed = (ph: ProjectPhase) => {
  const need = ph.items.reduce((n, i) => n + i.need, 0);
  return { need, given: ph.items.reduce((n, i) => n + Math.min(i.given, i.need), 0) };
};

function PhaseCard({ ph, current }: { ph: ProjectPhase; current: boolean }) {
  const items = usePager(ph.items, "project-items", `${ph.phase}`);
  return (
    <article class="ar-card fs-cream fs-phase-detail">
      <div class="ar-card-top">
        {ph.done ? (
          <span class="ar-tag green">{tr("Done", "Terminée")}</span>
        ) : current ? (
          <span class="ar-tag keep">{tr("Under way", "En cours")}</span>
        ) : (
          <span class="ar-tag dark">{tr("To come", "À venir")}</span>
        )}
        <span class="fs-cream-when">{tr(`Phase ${ph.phase}`, `Phase ${ph.phase}`)}</span>
      </div>
      <div class="fs-cream-body">
        <h2>{phaseName(ph)}</h2>
        <header class="fs-cream-head">
          <h3>{tr("Items asked", "Objets demandés")}</h3>
          <Pager page={items.page} pages={items.pages} go={items.go} />
        </header>
        {ph.items.length ? (
          <ul class="fs-phase-items" {...items.list}>
            {items.items.map((i) => {
              const left = Math.max(0, i.need - i.given);
              const ok = left === 0 || i.have >= left;
              return (
                <li key={i.id} class={left === 0 ? "done" : ""}>
                  <ItemImg item={i} small />
                  <span class="fs-phase-name">{itemName(i)}</span>
                  <span class="fs-phase-nums">
                    <span>
                      <b>{num(Math.min(i.given, i.need))}</b>/{num(i.need)}
                    </span>
                    {left > 0 && <small class={ok ? "pos" : "neg"}>{tr(`have ${num(i.have)}`, `en réserve ${num(i.have)}`)}</small>}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>{tr("ArcTracker lists no item for this phase.", "ArcTracker n'indique aucun objet pour cette phase.")}</Empty>
        )}
        {ph.rewards.length > 0 && (
          <>
            <header class="fs-cream-head">
              <h3>{tr("Rewards", "Récompenses")}</h3>
            </header>
            <ul class="fs-rewards">
              {ph.rewards.slice(0, 4).map((r, i) => (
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

function Phases({ pr, sel, pick }: { pr: ProjectRow; sel: number; pick(p: number): void }) {
  const current = pr.phases.find((p) => !p.done)?.phase;
  const list = usePager(pr.phases, "project-phases", pr.id);
  return (
    <section class="fs-col">
      <header class="fs-col-head">
        <h3 class="ar-h">{txt(pr.name) || pr.id}</h3>
        <Pager page={list.page} pages={list.pages} go={list.go} />
      </header>
      <ul class="fs-rows" {...list.list}>
        {list.items.map((ph) => {
          const h = handed(ph);
          return (
            <li key={ph.phase}>
              <button class={`fs-raid fs-phase${ph.done ? " extracted" : ph.phase === current ? " current" : ""}${ph.phase === sel ? " on" : ""}`} onClick={() => pick(ph.phase)}>
                <span class="fs-raid-where">
                  <strong>{phaseName(ph)}</strong>
                  <small>
                    {ph.done ? tr("Done", "Terminée") : ph.phase === current ? tr("Under way", "En cours") : tr("To come", "À venir")}
                  </small>
                </span>
                <span class="fs-phase-bar">
                  <span class="fs-have">
                    <b>{num(h.given)}</b>/{num(h.need)}
                  </span>
                  <Bar value={h.given} max={h.need} ok={ph.done} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Projects({ s }: { s: FlareState }) {
  const projects = s.projects ?? [];
  const [pid, setPid] = useKept<string | undefined>("project", undefined);
  const [phase, setPhase] = useKept<number | undefined>("project-phase", undefined);
  if (!projects.length)
    return (
      <section class="ar-panel fs-page-empty">
        <h3 class="ar-h">{tr("Projects", "Projets")}</h3>
        <Empty>{tr("No project is running right now.", "Aucun projet en cours en ce moment.")}</Empty>
      </section>
    );
  const pr = projects.find((p) => p.id === pid) ?? projects[0]!;
  const current = pr.phases.find((p) => !p.done) ?? pr.phases[pr.phases.length - 1];
  const sel = pr.phases.find((p) => p.phase === phase) ?? current;

  return (
    <div class="fs-projects">
      <div class="fs-page">
        {projects.length > 1 && (
          <div class="fs-tools">
            <div class="fs-chips">
              {projects.map((p) => (
                <Chip key={p.id} on={p.id === pr.id} onPress={() => { setPid(p.id); setPhase(undefined); }}>
                  {txt(p.name) || p.id}
                </Chip>
              ))}
            </div>
          </div>
        )}
        <Phases pr={pr} sel={sel?.phase ?? 0} pick={setPhase} />
      </div>
      {sel ? <PhaseCard ph={sel} current={sel.phase === current?.phase} /> : <div />}
    </div>
  );
}
