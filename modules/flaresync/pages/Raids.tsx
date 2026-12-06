// Raids: summary (profit, average, raids per map), the recent raids in pages, and the detail of the one touched as
// a cream card (outcome, stats, loot), as far as ArcTracker's rounds give them.
import { tr } from "../../../apps/widget/src/i18n.ts";
import { mapName, num } from "../store.ts";
import type { FlareState, RaidRow } from "../types.ts";
import { duration, Empty, has, ItemImg, itemName, Line, Pager, signed, tone, useKept, usePager, when } from "./parts.tsx";

/** "Extracted" / "Knocked out by …" / "Dead"; nothing when the API did not say. */
export function outcomeText(r: RaidRow) {
  if (r.outcome === "extracted") return tr("Extracted", "Extrait");
  if (r.outcome === "died") return r.killedBy ? tr(`Knocked out by ${r.killedBy}`, `Mis K.-O. par ${r.killedBy}`) : tr("Dead", "Mort");
  return "";
}

export function Outcome({ r }: { r: RaidRow }) {
  const t = outcomeText(r);
  return t ? <span class={`ar-tag ${r.outcome === "extracted" ? "green" : "red"}`}>{t}</span> : null;
}

/** Lines under "Raids per map". */
const MAX_MAPS = 5;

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

/** The stats the raid has, among `keys` (missing ones are left out): one line each, the value on the right. */
export function RaidStats({ r, keys, cols }: { r: RaidRow; keys: StatKey[]; cols?: boolean }) {
  const shown = keys.filter((k) => has(r[k]));
  if (!shown.length) return null;
  return (
    <dl class={`fs-stats${cols ? " cols" : ""}`}>
      {shown.map((k) => {
        const v = r[k]!;
        const [text, cls] =
          k === "profit" ? [signed(v), tone(v)] : k === "xp" ? [`+${num(v)}`, "xp"] : k === "durationS" ? [duration(v), ""] : [num(v), ""];
        return (
          <Line key={k} label={LABEL[k]()} cls={cls}>
            {text}
          </Line>
        );
      })}
    </dl>
  );
}

function Detail({ r }: { r: RaidRow }) {
  const loot = usePager(r.loot, "raid-loot", r.id);
  return (
    <article class="ar-card fs-cream fs-raid-detail">
      <div class="ar-card-top">
        <Outcome r={r} />
        <span class="fs-cream-when">{[when(r.at), has(r.durationS) ? duration(r.durationS) : ""].filter(Boolean).join(" · ")}</span>
      </div>
      <div class="fs-cream-body">
        <small class="ar-card-kicker">{tr("Raid", "Raid")}</small>
        <h2>{mapName(r.map, r.mapLabel)}</h2>
        <RaidStats r={r} cols keys={["profit", "value", "xp", "kills", "arcKills", "playerKills", "damage"]} />
        <header class="fs-cream-head">
          <h3>{tr("Loot", "Butin")}</h3>
          <Pager page={loot.page} pages={loot.pages} go={loot.go} />
        </header>
        {r.loot.length ? (
          <ul class="fs-loot" {...loot.list}>
            {loot.items.map((l, i) => (
              <li key={`${l.id}:${i}`}>
                <ItemImg item={l} qty={l.qty} small />
                <span>{itemName(l)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>{tr("No loot listed for this raid.", "Aucun butin indiqué pour ce raid.")}</Empty>
        )}
      </div>
    </article>
  );
}

export function Raids({ s }: { s: FlareState }) {
  const [picked, pick] = useKept<string | undefined>("raid", undefined);
  const list = usePager(s.raids, "raids");
  if (!s.raids.length)
    return (
      <section class="ar-panel fs-page-empty">
        <h3 class="ar-h">{tr("Raids", "Raids")}</h3>
        <Empty>{tr("No raid yet: they show up once ArcTracker has synced a match.", "Aucun raid : ils arrivent quand ArcTracker a synchronisé une partie.")}</Empty>
      </section>
    );

  const sel = s.raids.find((r) => r.id === picked) ?? s.raids[0]!;
  const withProfit = s.raids.filter((r) => has(r.profit));
  const sum = s.raidSummary;
  // The panel never scrolls: past MAX_MAPS lines, the rest add up under "Other maps".
  const allMaps = Object.entries(sum?.perMap ?? {}).sort((a, b) => b[1] - a[1]);
  const perMap =
    allMaps.length > MAX_MAPS
      ? [...allMaps.slice(0, MAX_MAPS - 1), ["", allMaps.slice(MAX_MAPS - 1).reduce((n, [, c]) => n + c, 0)] as [string, number]]
      : allMaps;
  const labels = new Map(s.raids.filter((r) => r.mapLabel).map((r) => [r.map, r.mapLabel]));

  return (
    <div class="fs-raids">
      <section class="ar-panel fs-raid-sum">
        <h3 class="ar-h">{tr("Summary", "Résumé")}</h3>
        <dl class="fs-stats">
          <Line label={tr("Raids", "Raids")}>{num(s.raids.length)}</Line>
          {withProfit.length > 0 && sum && has(sum.profit) && (
            <Line label={tr("Total profit", "Profit total")} cls={tone(sum.profit)}>
              {signed(sum.profit)}
            </Line>
          )}
          {withProfit.length > 0 && sum && has(sum.avgProfit) && (
            <Line label={tr("Average profit", "Profit moyen")} cls={tone(sum.avgProfit)}>
              {signed(sum.avgProfit)}
            </Line>
          )}
        </dl>
        {perMap.length > 0 && (
          <>
            <h3 class="ar-h">{tr("Raids per map", "Raids par carte")}</h3>
            <dl class="fs-stats small">
              {perMap.map(([m, n]) => (
                <Line key={m} label={m ? mapName(m, labels.get(m)) : tr("Other maps", "Autres cartes")}>
                  {num(n)}
                </Line>
              ))}
            </dl>
          </>
        )}
      </section>

      <section class="fs-col fs-raid-list">
        <header class="fs-col-head">
          <h3 class="ar-h">{tr("Recent raids", "Raids récents")}</h3>
          <Pager page={list.page} pages={list.pages} go={list.go} />
        </header>
        <ul class="fs-rows" {...list.list}>
          {list.items.map((r) => (
            <li key={r.id}>
              <button class={`fs-raid ${r.outcome}${r.id === sel.id ? " on" : ""}`} onClick={() => pick(r.id)}>
                <span class="fs-raid-where">
                  <strong>{mapName(r.map, r.mapLabel)}</strong>
                  <small>{[outcomeText(r), when(r.at)].filter(Boolean).join(" · ")}</small>
                </span>
                <b class={`fs-num ${has(r.profit) ? tone(r.profit) : ""}`}>{has(r.profit) ? signed(r.profit) : ""}</b>
                <b class="fs-num xp">{has(r.xp) ? `+${num(r.xp)} XP` : ""}</b>
                <b class="fs-num">{has(r.kills) ? tr(r.kills === 1 ? "1 kill" : `${num(r.kills)} kills`, `${num(r.kills)} élim.`) : ""}</b>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <Detail r={sel} />
    </div>
  );
}
