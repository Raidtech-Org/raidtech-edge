// Raids: summary (profit, average, raids per map), the recent raids, and the detail of the one touched
// (outcome banner, stats, loot), as far as ArcTracker's rounds give them.
import { tr } from "../../../apps/widget/src/i18n.ts";
import { mapName, num } from "../store.ts";
import type { FlareState, RaidRow } from "../types.ts";
import { duration, Empty, has, ItemImg, itemName, signed, tone, useKept, when } from "./parts.tsx";

/** "Extracted" / "Knocked out by …" / "Dead"; nothing when the API did not say. */
export function outcomeText(r: RaidRow) {
  if (r.outcome === "extracted") return tr("Extracted", "Extrait");
  if (r.outcome === "died") return r.killedBy ? tr(`Knocked out by ${r.killedBy}`, `Mis K.-O. par ${r.killedBy}`) : tr("Dead", "Mort");
  return "";
}

export function Outcome({ r }: { r: RaidRow }) {
  const t = outcomeText(r);
  return t ? <span class={`fs-tag ${r.outcome === "extracted" ? "green" : "red"}`}>{t}</span> : null;
}

type StatKey = "profit" | "value" | "xp" | "kills" | "arcKills" | "playerKills" | "damage" | "durationS";
const LABEL: Record<StatKey, () => string> = {
  profit: () => tr("Profit", "Profit"),
  value: () => tr("Value brought back", "Valeur ramenée"),
  xp: () => tr("XP", "XP"),
  kills: () => tr("Kills", "Éliminations"),
  arcKills: () => tr("ARC destroyed", "ARC détruits"),
  playerKills: () => tr("Raiders eliminated", "Raiders éliminés"),
  damage: () => tr("Damage", "Dégâts"),
  durationS: () => tr("Duration", "Durée"),
};

/** The stats the raid has, among `keys` (missing ones are left out). */
export function RaidStats({ r, keys }: { r: RaidRow; keys: StatKey[] }) {
  const shown = keys.filter((k) => has(r[k]));
  if (!shown.length) return null;
  return (
    <dl class="fs-stats">
      {shown.map((k) => {
        const v = r[k]!;
        const [text, cls] =
          k === "profit" ? [signed(v), tone(v)] : k === "xp" ? [`+${num(v)}`, "amber"] : k === "durationS" ? [duration(v), ""] : [num(v), ""];
        return (
          <div key={k}>
            <dt>{LABEL[k]()}</dt>
            <dd class={cls}>{text}</dd>
          </div>
        );
      })}
    </dl>
  );
}

function Detail({ r }: { r: RaidRow }) {
  const t = outcomeText(r);
  return (
    <section class="fs-card fs-raid-detail">
      <div class={`fs-banner ${r.outcome === "extracted" ? "green" : r.outcome === "died" ? "red" : ""}`}>
        <strong>{mapName(r.map, r.mapLabel)}</strong>
        {t && <span>{t}</span>}
        <small>{when(r.at)}</small>
      </div>
      <RaidStats r={r} keys={["profit", "value", "xp", "kills", "arcKills", "playerKills", "damage", "durationS"]} />
      <h4 class="fs-sub">{tr("Loot", "Butin")}</h4>
      {r.loot.length ? (
        <ul class="fs-loot">
          {r.loot.map((l, i) => (
            <li key={`${l.id}:${i}`}>
              <ItemImg item={l} qty={l.qty} small />
              <span>{itemName(l)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>{tr("No loot listed for this raid.", "Aucun butin indiqué pour ce raid.")}</Empty>
      )}
    </section>
  );
}

export function Raids({ s }: { s: FlareState }) {
  const [picked, pick] = useKept<string | undefined>("raid", undefined);
  if (!s.raids.length)
    return (
      <div class="fs-card fs-page-empty">
        <h3 class="fs-title">{tr("Raids", "Raids")}</h3>
        <Empty>{tr("No raid yet: they show up once ArcTracker has synced a match.", "Aucun raid : ils arrivent quand ArcTracker a synchronisé une partie.")}</Empty>
      </div>
    );

  const sel = s.raids.find((r) => r.id === picked) ?? s.raids[0]!;
  const withProfit = s.raids.filter((r) => has(r.profit));
  const sum = s.raidSummary;
  const perMap = Object.entries(sum?.perMap ?? {}).sort((a, b) => b[1] - a[1]);
  const labels = new Map(s.raids.filter((r) => r.mapLabel).map((r) => [r.map, r.mapLabel]));

  return (
    <div class="fs-raids">
      <section class="fs-card fs-raid-sum">
        <h3 class="fs-title">{tr("Summary", "Résumé")}</h3>
        <dl class="fs-stats col">
          <div>
            <dt>{tr("Raids", "Raids")}</dt>
            <dd>{num(s.raids.length)}</dd>
          </div>
          {withProfit.length > 0 && sum && has(sum.profit) && (
            <div>
              <dt>{tr("Total profit", "Profit total")}</dt>
              <dd class={tone(sum.profit)}>{signed(sum.profit)}</dd>
            </div>
          )}
          {withProfit.length > 0 && sum && has(sum.avgProfit) && (
            <div>
              <dt>{tr("Average profit", "Profit moyen")}</dt>
              <dd class={tone(sum.avgProfit)}>{signed(sum.avgProfit)}</dd>
            </div>
          )}
        </dl>
        {perMap.length > 0 && (
          <>
            <h4 class="fs-sub">{tr("Raids per map", "Raids par carte")}</h4>
            <div class="fs-maps">
              {perMap.map(([m, n]) => (
                <span key={m} class="fs-chip static">
                  {mapName(m, labels.get(m))}
                  <em>{num(n)}</em>
                </span>
              ))}
            </div>
          </>
        )}
      </section>

      <section class="fs-card fs-raid-list">
        <h3 class="fs-title">{tr("Recent raids", "Raids récents")}</h3>
        <ul class="fs-scroll">
          {s.raids.map((r) => (
            <li key={r.id}>
              <button class={`fs-raid${r.id === sel.id ? " on" : ""}`} onClick={() => pick(r.id)}>
                <span class="fs-raid-where">
                  <strong>{mapName(r.map, r.mapLabel)}</strong>
                  <small>{[when(r.at), has(r.durationS) ? duration(r.durationS) : ""].filter(Boolean).join(" · ")}</small>
                </span>
                <Outcome r={r} />
                <span class="fs-raid-nums">
                  {has(r.profit) && <b class={tone(r.profit)}>{signed(r.profit)}</b>}
                  {has(r.xp) && <b class="amber">{`+${num(r.xp)} XP`}</b>}
                  {has(r.kills) && <b>{tr(r.kills === 1 ? "1 kill" : `${num(r.kills)} kills`, `${num(r.kills)} élim.`)}</b>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <Detail r={sel} />
    </div>
  );
}
