// Home: four counters, the last raid (a cream card, as RaiderFlare's destination card) and the workshop, side by side.
// A counter or the card opens its page.
import { tr } from "../../../apps/widget/src/i18n.ts";
import type { FlarePage } from "../FlareSyncView.tsx";
import { mapName, num, txt } from "../store.ts";
import type { FlareState } from "../types.ts";
import { Outcome, RaidStats } from "./Raids.tsx";
import { Empty, has, when } from "./parts.tsx";

function Counter({ label, value, sub, accent, onPress }: { label: string; value: string; sub?: string; accent?: boolean; onPress(): void }) {
  return (
    <button class={`ar-panel fs-counter${accent ? " accent" : ""}`} onClick={onPress}>
      <small>{label}</small>
      <strong>{value}</strong>
      <span>{sub ?? " "}</span>
    </button>
  );
}

export function Home({ s, go }: { s: FlareState; go(p: FlarePage): void }) {
  // The hub always sends counters with an ok state; if not, the lists give the same numbers.
  const c = s.counters ?? {
    ready: s.quests.filter((q) => q.ready).length,
    quests: s.quests.filter((q) => !q.research).length,
    tasks: s.quests.filter((q) => q.research).length,
    toFind: s.needed.reduce((n, x) => n + Math.max(0, x.need - x.have), 0),
    toFindItems: s.needed.length,
    stash: undefined,
    stashMax: undefined,
    stashValue: undefined,
  };
  const last = s.raids[0];
  const stations = s.stations.filter((st) => st.max > 0);

  return (
    <div class="fs-home">
      <div class="fs-counters">
        <Counter accent label={tr("Ready to hand in", "Prêtes à rendre")} value={num(c.ready)} sub={tr("quests", "quêtes")} onPress={() => go("quests")} />
        <Counter label={tr("Quests in progress", "Quêtes en cours")} value={num(c.quests)} sub={
            c.tasks
              ? tr(`+ ${num(c.tasks)} research tasks`, `+ ${num(c.tasks)} tâches de recherche`)
              : tr(`${num(s.completedQuests)} completed`, `${num(s.completedQuests)} terminées`)
          }
          onPress={() => go("quests")}
        />
        <Counter
          label={tr("Still to find", "Encore à trouver")}
          value={num(c.toFind)}
          sub={tr(`over ${num(c.toFindItems)} items`, `sur ${num(c.toFindItems)} objets`)}
          onPress={() => go("needed")}
        />
        <Counter
          label={tr("Stash", "Réserve")}
          value={has(c.stash) ? (has(c.stashMax) ? `${num(c.stash)}/${num(c.stashMax)}` : num(c.stash)) : "–"}
          sub={has(c.stashValue) ? tr(`worth ${num(c.stashValue)}`, `valeur ${num(c.stashValue)}`) : undefined}
          onPress={() => go("stash")}
        />
      </div>

      <button class="ar-card fs-cream fs-last" onClick={() => go("raids")}>
        <div class="ar-card-top">
          {last ? <Outcome r={last} /> : <span />}
          {last && <span class="fs-cream-when">{when(last.at)}</span>}
        </div>
        <div class="fs-cream-body">
          <small class="ar-card-kicker">{tr("Last raid", "Dernier raid")}</small>
          {last ? (
            <>
              <h2>{mapName(last.map, last.mapLabel)}</h2>
              <RaidStats r={last} keys={["profit", "value", "xp", "kills", "arcKills", "playerKills", "durationS"]} cols />
            </>
          ) : (
            <Empty>{tr("No raid yet: they show up once ArcTracker has synced a match.", "Aucun raid : ils arrivent quand ArcTracker a synchronisé une partie.")}</Empty>
          )}
        </div>
      </button>

      <section class="ar-panel fs-workshop">
        <h3 class="ar-h">{tr("Workshop", "Atelier")}</h3>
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
      </section>
    </div>
  );
}
