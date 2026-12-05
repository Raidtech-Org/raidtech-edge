// Home: four counters, the last raid and the workshop, side by side (a counter or card opens its page).
import type { ComponentChildren } from "preact";
import { tr } from "../../../apps/widget/src/i18n.ts";
import type { FlarePage } from "../FlareSyncView.tsx";
import { mapName, num, txt } from "../store.ts";
import type { FlareState } from "../types.ts";
import { Outcome, RaidStats } from "./Raids.tsx";
import { Empty, has, when } from "./parts.tsx";

function Counter({ label, value, sub, accent, onPress }: { label: string; value: string; sub?: string; accent?: boolean; onPress(): void }) {
  return (
    <button class={`fs-card fs-counter${accent ? " accent" : ""}`} onClick={onPress}>
      <small>{label}</small>
      <strong>{value}</strong>
      {sub && <span>{sub}</span>}
    </button>
  );
}

const Card = ({ title, side, onPress, children, cls }: { title: string; side?: ComponentChildren; onPress?(): void; children: ComponentChildren; cls: string }) => (
  <section class={`fs-card fs-home-card ${cls}`} onClick={onPress}>
    <header class="fs-card-head">
      <h3 class="fs-title">{title}</h3>
      {side}
    </header>
    {children}
  </section>
);

export function Home({ s, go }: { s: FlareState; go(p: FlarePage): void }) {
  // The hub always sends counters with an ok state; if not, the lists give the same numbers.
  const c = s.counters ?? {
    ready: s.quests.filter((q) => q.ready).length,
    quests: s.quests.length,
    toFind: s.needed.reduce((n, x) => n + Math.max(0, x.need - x.have), 0),
    toFindItems: s.needed.length,
    stash: undefined,
    stashValue: undefined,
  };
  const last = s.raids[0];
  const stations = s.stations.filter((st) => st.max > 0);

  return (
    <div class="fs-home">
      <div class="fs-counters">
        <Counter accent label={tr("Ready to hand in", "Prêtes à rendre")} value={num(c.ready)} onPress={() => go("quests")} />
        <Counter label={tr("Quests in progress", "Quêtes en cours")} value={num(c.quests)} onPress={() => go("quests")} />
        <Counter
          label={tr("Still to find", "Encore à trouver")}
          value={num(c.toFind)}
          sub={tr(`over ${num(c.toFindItems)} items`, `sur ${num(c.toFindItems)} objets`)}
          onPress={() => go("needed")}
        />
        <Counter
          label={tr("Stash", "Coffre")}
          value={has(c.stash) ? num(c.stash) : "–"}
          sub={has(c.stashValue) ? tr(`worth ${num(c.stashValue)}`, `valeur ${num(c.stashValue)}`) : undefined}
          onPress={() => go("sell")}
        />
      </div>

      <Card cls="fs-last" title={tr("Last raid", "Dernier raid")} side={last && <span class="fs-soft">{when(last.at)}</span>} onPress={() => go("raids")}>
        {last ? (
          <>
            <div class="fs-last-map">
              <strong>{mapName(last.map, last.mapLabel)}</strong>
              <Outcome r={last} />
            </div>
            <RaidStats r={last} keys={["profit", "value", "xp", "kills"]} />
          </>
        ) : (
          <Empty>{tr("No raid yet: they show up once ArcTracker has synced a match.", "Aucun raid : ils arrivent quand ArcTracker a synchronisé une partie.")}</Empty>
        )}
      </Card>

      <Card cls="fs-workshop" title={tr("Workshop", "Atelier")}>
        {stations.length ? (
          <ul class="fs-stations">
            {stations.map((st) => (
              <li key={st.id} class={st.level >= st.max ? "max" : ""}>
                <span class="fs-station-name">{txt(st.name) || st.id}</span>
                <span class="fs-pips" aria-label={`${st.level}/${st.max}`}>
                  {Array.from({ length: st.max }, (_, i) => (
                    <i key={i} class={i < st.level ? "on" : ""} />
                  ))}
                </span>
                <b>
                  {st.level}/{st.max}
                </b>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>{tr("No workshop data yet.", "Pas encore de données d'atelier.")}</Empty>
        )}
      </Card>
    </div>
  );
}
