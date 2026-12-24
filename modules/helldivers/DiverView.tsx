// DiverLink, the Helldivers 2 Edge: the Galactic War at a glance. A War page (the Major Order and the planets fought
// over now), the Dispatches from Super Earth, and the island's settings. Its own look: a dark war table with the
// game's hazard yellow for what is ours to do and each faction's color for the enemy (no game art).
import { Fragment } from "preact";
import { useEffect, useState } from "preact/hooks";
import { useNow } from "../../apps/widget/src/hooks.ts";
import { tr, useLang } from "../../apps/widget/src/i18n.ts";
import { GearIcon, ReloadIcon } from "../../apps/widget/src/icons.tsx";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { ClockGlyph, DiverLinkIcon, DiversGlyph, FactionGlyph, MedalGlyph, TargetGlyph } from "./glyphs.tsx";
import { count, day, orderSeen, percent, saveSettings, span, useLite, useWar, warRequest } from "./store.ts";
import type { HdDispatch, HdFront, HdOrder, HdSettings, HdState } from "./types.ts";
import { factionName } from "./war.ts";
import "./diver.css";

type Page = "war" | "news" | "settings";

const credit = () =>
  tr(
    "DiverLink, an unofficial Edge for Helldivers 2, not affiliated with Arrowhead Game Studios or Sony Interactive Entertainment",
    "DiverLink, Edge non officiel pour Helldivers 2, sans lien avec Arrowhead Game Studios ni Sony Interactive Entertainment",
  );

/** The game's emphasis marks (<i=1>Tarsh</i>, <i=3>TITLE</i>) as emphasis; blank lines as paragraphs. */
export function Marked({ text }: { text: string }) {
  const paragraphs = text.replace(/\r/g, "").split(/\n{2,}/);
  return (
    <>
      {paragraphs.map((p, i) => (
        <p key={i}>
          {p.split("\n").map((line, j) => (
            <Fragment key={j}>
              {j > 0 && <br />}
              {line.split(/(<i=\d+>[\s\S]*?<\/i>)/).map((part, k) => {
                const m = /^<i=(\d+)>([\s\S]*?)<\/i>$/.exec(part);
                return m ? (
                  <strong key={k} class={`dl-em dl-em-${m[1]}`}>
                    {m[2]}
                  </strong>
                ) : (
                  part.replace(/<\/?i(=\d+)?>/g, "")
                );
              })}
            </Fragment>
          ))}
        </p>
      ))}
    </>
  );
}

/** A task's text with its planet's name picked out, as the game writes it (in yellow capitals). */
function TaskLabel({ label, planet }: { label: string; planet?: string }) {
  const at = planet ? label.indexOf(planet) : -1;
  if (!planet || at < 0) return <>{label}</>;
  return (
    <>
      {label.slice(0, at)}
      <strong class="dl-planet">{planet}</strong>
      {label.slice(at + planet.length)}
    </>
  );
}

/** A bar as the game draws them: what we hold in blue stripes, what is left in the enemy's red. */
function Bar({ v, text }: { v: number; text?: string }) {
  const w = Math.max(0, Math.min(1, v)) * 100;
  return (
    <span class="dl-bar" style={{ "--v": `${w}%` }}>
      <i />
      {text && <b>{text}</b>}
    </span>
  );
}

function Order({ o, fronts, now }: { o: HdOrder | null; fronts: HdFront[]; now: number }) {
  if (!o || o.endsAt <= now)
    return (
      <section class="dl-order empty">
        <header class="dl-order-head">
          <TargetGlyph />
          {tr("Major Order", "Ordre prioritaire")}
        </header>
        <strong class="dl-order-none">{tr("No Major Order right now", "Pas d'ordre prioritaire pour le moment")}</strong>
        <p class="dl-muted">{tr("High Command will issue the next one soon", "Le Haut commandement donnera le prochain bientôt")}</p>
      </section>
    );
  const byIndex = new Map(fronts.map((f) => [f.index, f]));
  return (
    <section class="dl-order">
      <div class="dl-ends">
        <span>{tr("Ends in:", "Fin dans :")}</span>
        <b>{span(o.endsAt - now)}</b>
      </div>
      <header class="dl-order-head">
        <TargetGlyph />
        {o.title}
      </header>
      <div class="dl-scroll">
        {o.brief && (
          <div class="dl-brief">
            <Marked text={o.brief} />
          </div>
        )}
        <ol class="dl-tasks">
          {o.tasks.map((t, i) => {
            const f = t.planet !== undefined ? byIndex.get(t.planet) : undefined;
            const bar =
              t.goal !== undefined
                ? { v: t.progress / t.goal, text: `${count(t.progress, true)} / ${count(t.goal, true)}` }
                : !t.done && f
                  ? { v: f.progress, text: percent(f.progress) }
                  : null;
            return (
              <li key={i} class={t.done ? "done" : ""}>
                <span class="dl-opt">{tr(`Objective ${i + 1}`, `Objectif ${i + 1}`)}</span>
                <span class="dl-task-line">
                  <span class="dl-task-label">
                    <TaskLabel label={t.label} planet={f?.name} />
                  </span>
                  <span class="dl-check" role="img" aria-label={t.done ? tr("Done", "Accompli") : tr("To do", "À faire")} />
                </span>
                {bar && <Bar v={bar.v} text={bar.text} />}
              </li>
            );
          })}
        </ol>
      </div>
      {o.medals !== undefined && (
        <footer class="dl-reward">
          <span>
            <small>{tr("Reward", "Récompense")}</small>
            {tr("War Bond medals", "Médailles d'obligations de guerre")}
          </span>
          <span class="dl-medal-box">
            <MedalGlyph />
            {o.medals}
          </span>
        </footer>
      )}
    </section>
  );
}

function Front({ f, now, lang }: { f: HdFront; now: number; lang: "en" | "fr" }) {
  const left = f.endsAt !== undefined ? f.endsAt - now : undefined;
  const defense = f.kind === "defense";
  return (
    <article class={`dl-front e${f.enemy} ${f.kind}${f.inOrder ? " mo" : ""}`}>
      <header class="dl-front-band">
        <FactionGlyph f={f.enemy} />
        <span class="dl-foe">{factionName(f.enemy, lang)}</span>
        <span class="dl-divers" title={tr("Helldivers there now", "Helldivers sur place")}>
          <DiversGlyph />
          {count(f.players, true)}
        </span>
      </header>
      <div class="dl-front-body">
        <span class="dl-front-kind">
          <span class="dl-label">{defense ? tr("Defense", "Défense") : tr("Liberation", "Libération")}</span>
          {f.inOrder && <span class="dl-mo">{tr("Major Order", "Ordre prioritaire")}</span>}
        </span>
        <strong class="dl-front-name">{f.name}</strong>
        <small class="dl-sector">{f.sector ? tr(`${f.sector} sector`, `Secteur ${f.sector}`) : factionName(f.enemy, lang)}</small>
        <span class="dl-pct">
          {percent(f.progress)} {defense ? tr("defended", "défendu") : tr("liberated", "libéré")}
        </span>
        <Bar v={f.progress} />
        <footer class="dl-front-foot">
          {left !== undefined ? (
            <span class={left < 3600_000 ? "urgent" : ""}>
              <ClockGlyph />
              {left > 0 ? span(left) : tr("Ending", "Se termine")}
            </span>
          ) : f.regen > 0 ? (
            <span>{tr(`Enemy regen ${(f.regen * 100).toFixed(1)}%/h`, `Régén. ennemie ${(f.regen * 100).toFixed(1).replace(".", ",")} %/h`)}</span>
          ) : (
            <span />
          )}
        </footer>
      </div>
    </article>
  );
}
function War({ s, now, lang }: { s: HdState; now: number; lang: "en" | "fr" }) {
  return (
    <div class="dl-war">
      <Order o={s.order} fronts={s.fronts} now={now} />
      {s.fronts.length ? (
        <div class="dl-fronts">
          {s.fronts.map((f) => (
            <Front key={f.index} f={f} now={now} lang={lang} />
          ))}
        </div>
      ) : (
        <div class="dl-empty">{tr("No front open right now", "Aucun front ouvert pour le moment")}</div>
      )}
    </div>
  );
}

function News({ news }: { news: HdDispatch[] }) {
  if (!news.length) return <div class="dl-empty">{tr("No dispatch in the last two weeks", "Aucune dépêche ces deux dernières semaines")}</div>;
  return (
    <div class="dl-news">
      {news.map((n) => (
        <article key={n.id} class="dl-dispatch">
          <header class="dl-dispatch-head">
            <span class="dl-label">{tr("Dispatch", "Dépêche")}</span>
            <span class="dl-date">{day(n.at)}</span>
          </header>
          <div class="dl-dispatch-text">
            <Marked text={n.text} />
          </div>
        </article>
      ))}
    </div>
  );
}

function Toggle({ on, label, onChange }: { on: boolean; label: string; onChange(on: boolean): void }) {
  return (
    <button class={`dl-switch${on ? " on" : ""}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

function Settings({ s }: { s: HdState }) {
  const { toast } = useNav();
  const set = (patch: Partial<HdSettings>) => saveSettings(patch).catch((e: Error) => toast(e.message, "error"));
  const rows: { key: keyof HdSettings; label: string; hint: string; off?: boolean }[] = [
    { key: "order", label: tr("New Major Order", "Nouvel ordre prioritaire"), hint: tr("A pop-up in the island when High Command issues one", "Une pop-up dans l'Island quand le Haut commandement en donne un") },
    { key: "defense", label: tr("Defenses", "Défenses"), hint: tr("When the enemy attacks one of our planets", "Quand l'ennemi attaque une de nos planètes") },
    { key: "results", label: tr("Results", "Résultats"), hint: tr("A planet liberated, held or lost", "Une planète libérée, tenue ou perdue") },
    {
      key: "onlyOrder",
      label: tr("Only the Major Order's planets", "Seulement les planètes de l'ordre"),
      hint: tr("Defenses and results of the other planets stay quiet", "Les défenses et résultats des autres planètes restent silencieux"),
      off: !s.settings.defense && !s.settings.results,
    },
  ];
  return (
    <div class="dl-settings">
      <section class="dl-panel">
        <header class="dl-panel-head">{tr("Edge Island pop-ups", "Pop-ups de l'Edge Island")}</header>
        {rows.map((r) => (
          <div key={r.key} class={`dl-row${r.off ? " off" : ""}`}>
            <span class="dl-row-text">
              <strong>{r.label}</strong>
              <small>{r.hint}</small>
            </span>
            <Toggle on={s.settings[r.key]} label={r.label} onChange={(on) => set({ [r.key]: on })} />
          </div>
        ))}
      </section>
      <section class="dl-panel dl-about">
        <header class="dl-panel-head">{tr("Sources", "Sources")}</header>
        <p>
          {tr(
            "The war comes from the game's own servers, read every minute while the Xeneon is on (a community mirror, api.helldivers2.dev, if they fail). Planet names from the helldivers-2/json project.",
            "La guerre vient des serveurs du jeu, lus chaque minute tant que le Xeneon est allumé (un miroir communautaire, api.helldivers2.dev, s'ils tombent). Noms des planètes du projet helldivers-2/json.",
          )}
        </p>
      </section>
    </div>
  );
}

export function DiverView() {
  const s = useWar();
  const lite = useLite();
  const lang = useLang() === "fr" ? "fr" : "en";
  const now = useNow(1000).getTime();
  const { toast } = useNav();
  const [page, setPage] = useState<Page>("war");
  const [busy, setBusy] = useState(false);
  // Looking at the war page sees the new order (its red dot goes).
  useEffect(() => {
    if (page === "war") orderSeen();
  }, [page, s?.order?.id]);

  const refresh = () => {
    setBusy(true);
    warRequest("refresh")
      .then((r) => r.error && toast(r.error, "error"))
      .catch((e: Error) => toast(e.message, "error"))
      .finally(() => setBusy(false));
  };

  const tabs: { id: Page; label: string }[] = [
    { id: "war", label: tr("War", "Guerre") },
    { id: "news", label: tr("Dispatches", "Dépêches") },
  ];

  return (
    <div class={`dl-root${lite ? " dl-calm" : ""}`}>
      <header class="dl-top">
        <span class="dl-brand">
          <span class="dl-brand-mark">
            <DiverLinkIcon />
          </span>
          <span class="dl-brand-text">
            <strong>DiverLink</strong>
            <small>{tr("Galactic War", "Guerre galactique")}</small>
          </span>
        </span>
        <nav class="dl-tabs">
          {tabs.map((t, i) => (
            <button key={t.id} class={page === t.id ? "on" : ""} aria-pressed={page === t.id} onClick={() => setPage(t.id)}>
              {t.label}
              <small aria-hidden="true">{i + 1}</small>
            </button>
          ))}
        </nav>
        <span class="dl-top-right">
          {s?.fetchedAt ? (
            <span class="dl-stat" title={tr("Helldivers in a mission now", "Helldivers en mission maintenant")}>
              <DiversGlyph />
              <b>{count(s.players)}</b>
              <small>{tr("in combat", "au combat")}</small>
            </span>
          ) : null}
          <button class={`dl-icon-btn${busy ? " busy" : ""}`} onClick={refresh} disabled={busy} aria-label={tr("Refresh", "Actualiser")}>
            <ReloadIcon />
          </button>
          <button class={`dl-icon-btn${page === "settings" ? " on" : ""}`} onClick={() => setPage(page === "settings" ? "war" : "settings")} aria-label={tr("Settings", "Réglages")} aria-pressed={page === "settings"}>
            <GearIcon />
          </button>
        </span>
      </header>
      <main class="dl-stage">
        {!s ? null : page === "settings" ? (
          <Settings s={s} />
        ) : !s.fetchedAt ? (
          <div class="dl-empty">
            {s.error ? (
              <>
                <strong>{tr("Super Earth is not answering", "Super-Terre ne répond pas")}</strong>
                <small>{s.error}</small>
                <button class="dl-btn" onClick={refresh} disabled={busy}>
                  {tr("Try again", "Réessayer")}
                </button>
              </>
            ) : (
              <strong>{tr("Contacting Super Earth…", "Contact avec Super-Terre…")}</strong>
            )}
          </div>
        ) : page === "news" ? (
          <News news={s.news} />
        ) : (
          <War s={s} now={now} lang={lang} />
        )}
      </main>
      <footer class="dl-foot">
        {s?.error && s.fetchedAt ? (
          <span class="dl-stale">{tr(`Offline · war of ${span(now - s.fetchedAt)} ago`, `Hors ligne · guerre d'il y a ${span(now - s.fetchedAt)}`)}</span>
        ) : s?.source === "community" ? (
          <span>{tr("Via the community mirror", "Via le miroir communautaire")}</span>
        ) : (
          <span />
        )}
        <span class="dl-muted">{credit()}</span>
      </footer>
    </div>
  );
}
