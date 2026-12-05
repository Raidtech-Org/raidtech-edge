import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { useNow } from "../../apps/widget/src/hooks.ts";
import { HUB_HTTP } from "../../apps/widget/src/hub.ts";
import { tr, useLang } from "../../apps/widget/src/i18n.ts";
import { BackIcon, GearIcon, ReloadIcon, StarIcon } from "../../apps/widget/src/icons.tsx";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { RaidSettings, RaidView } from "./RaidView.tsx";
import { REGION_NAMES, arcRequest, clock, inCamera, inRaid, span, takeMatchStart, useArc, useRaid } from "./store.ts";
import { ARC_REGIONS, favEvent, favMap, isFavorite, type ArcEvent, type ArcState } from "./types.ts";
import "./arc.css";

/** Hours shown ahead (the hour in progress included). */
const HOURS = 12;

function EventCard({ e, fav, onTap }: { e: ArcEvent; fav: boolean; onTap(): void }) {
  return (
    <button class={`arc-card${fav ? " fav" : ""}`} onClick={onTap}>
      <span class="arc-card-icon">{e.icon ? <img src={HUB_HTTP + e.icon} alt="" draggable={false} /> : <span>{e.label.slice(0, 1)}</span>}</span>
      <span class="arc-card-text">
        <strong>{e.label}</strong>
        <small>
          {e.category === "major" && <em class="arc-major">{tr("Major", "Majeure")}</em>}
          {e.map}
        </small>
      </span>
      {fav && (
        <span class="arc-card-star">
          <StarIcon filled />
        </span>
      )}
    </button>
  );
}

function Timeline({ s, onlyFavs, now }: { s: ArcState; onlyFavs: boolean; now: number }) {
  const { toast } = useNav();
  const slots = new Map<number, ArcEvent[]>();
  for (const e of s.events) {
    if (e.end <= now || e.start > now + HOURS * 3600_000) continue;
    if (onlyFavs && !isFavorite(s.favorites, e)) continue;
    // Everything in progress goes in the first column.
    const key = e.start <= now ? 0 : e.start;
    slots.set(key, [...(slots.get(key) ?? []), e]);
  }

  const toggle = (e: ArcEvent) => {
    const key = favEvent(e.name);
    const on = !s.favorites.includes(key);
    arcRequest("favorite", { key, on }).then(
      () => toast(on ? tr(`${e.label}: reminder on`, `${e.label} : rappel activé`) : tr(`${e.label}: reminder off`, `${e.label} : rappel désactivé`)),
      (err: Error) => toast(err.message, "error"),
    );
  };

  if (!slots.size) {
    return (
      <div class="empty arc-empty">
        {onlyFavs
          ? tr("No favorite in the next hours. Tap a condition to get a reminder.", "Aucun favori dans les prochaines heures. Touche une condition pour avoir un rappel.")
          : tr("Nothing scheduled for now.", "Rien de prévu pour le moment.")}
      </div>
    );
  }

  return (
    <div class="arc-timeline">
      {[...slots.entries()].map(([start, list]) => {
        const live = start === 0;
        const ends = Math.min(...list.map((e) => e.end));
        return (
          <section key={start} class={`arc-slot${live ? " live" : ""}`}>
            <header>
              {live ? (
                <>
                  <strong>
                    <i class="arc-dot" /> {tr("Now", "En cours")}
                  </strong>
                  <small>{tr(`ends in ${span(ends - now)}`, `fin dans ${span(ends - now)}`)}</small>
                </>
              ) : (
                <>
                  <strong>{clock(start)}</strong>
                  <small>{tr(`in ${span(start - now)}`, `dans ${span(start - now)}`)}</small>
                </>
              )}
            </header>
            <div class="arc-slot-list">
              {list.map((e) => (
                <EventCard key={`${e.mapId}|${e.name}`} e={e} fav={isFavorite(s.favorites, e)} onTap={() => toggle(e)} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Settings({ s }: { s: ArcState }) {
  const { toast } = useNav();
  const fail = (err: Error) => toast(err.message, "error");
  const chip = (key: string, label: string) => {
    const on = s.favorites.includes(key);
    return (
      <button key={key} class={`arc-chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => arcRequest("favorite", { key, on: !on }).catch(fail)}>
        <StarIcon filled={on} />
        {label}
      </button>
    );
  };
  return (
    <div class="arc-settings">
      <section>
        <h2>{tr("Region", "Région")}</h2>
        <p>{tr("Conditions follow each region's peak hours: pick the servers you play on.", "Les conditions suivent les heures de pointe de chaque région : choisis celle de tes serveurs.")}</p>
        <div class="arc-chips">
          {ARC_REGIONS.map((r) => (
            <button key={r} class={`arc-chip${s.region === r ? " on" : ""}`} aria-pressed={s.region === r} onClick={() => arcRequest("set-region", { region: r }).catch(fail)}>
              {REGION_NAMES[r]?.() ?? r}
            </button>
          ))}
        </div>
      </section>
      <section>
        <h2>{tr("Favorite maps", "Cartes favorites")}</h2>
        <p>{tr("Every condition on these maps gets a reminder 5 minutes before it starts.", "Chaque condition sur ces cartes a un rappel 5 minutes avant de commencer.")}</p>
        <div class="arc-chips">{s.maps.map((m) => chip(favMap(m.id), m.label))}</div>
      </section>
      <section>
        <h2>{tr("Favorite conditions", "Conditions favorites")}</h2>
        <p>{tr("A reminder 5 minutes before, on any map.", "Un rappel 5 minutes avant, sur n'importe quelle carte.")}</p>
        <div class="arc-chips">{s.names.map((n) => chip(favEvent(n.id), n.label))}</div>
      </section>
    </div>
  );
}

function Conditions({ pages }: { pages: ComponentChildren }) {
  const s = useArc();
  const now = useNow(15_000).getTime();
  const { toast } = useNav();
  const [onlyFavs, setOnlyFavs] = useState(false);
  const [settings, setSettings] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!s)
    return (
      <div class="arc">
        <div class="arc-head">{pages}</div>
        <div class="empty">{tr("Loading…", "Chargement…")}</div>
      </div>
    );

  const reload = () => {
    setBusy(true);
    arcRequest("refresh")
      .then((r) => r.error && toast(r.error, "error"), (err: Error) => toast(err.message, "error"))
      .finally(() => setBusy(false));
  };

  const status = s.error
    ? tr(`Not updated: ${s.error}`, `Pas à jour : ${s.error}`)
    : s.fetchedAt
      ? `${REGION_NAMES[s.region]?.() ?? s.region} · ${tr("updated", "mis à jour à")} ${clock(s.fetchedAt)}`
      : tr("Downloading the schedule…", "Téléchargement du planning…");

  return (
    <div class="arc">
      <div class="arc-head">
        {!settings && pages}
        {settings ? (
          <button class="arc-round" onClick={() => setSettings(false)} aria-label={tr("Back", "Retour")}>
            <BackIcon />
          </button>
        ) : null}
        <h1>{settings ? tr("Reminders", "Rappels") : tr("Map conditions", "Conditions des cartes")}</h1>
        {!settings && (
          <div class="arc-tabs">
            <button class={onlyFavs ? "" : "on"} onClick={() => setOnlyFavs(false)}>
              {tr("All", "Toutes")}
            </button>
            <button class={onlyFavs ? "on" : ""} onClick={() => setOnlyFavs(true)}>
              <StarIcon filled={onlyFavs} />
              {tr("Favorites", "Favoris")}
            </button>
          </div>
        )}
        <span class={`arc-status${s.error ? " error" : ""}`}>{status}</span>
        {!settings && (
          <>
            <button class="arc-round" onClick={reload} disabled={busy} aria-label={tr("Refresh", "Actualiser")}>
              <ReloadIcon />
            </button>
            <button class="arc-round" onClick={() => setSettings(true)} aria-label={tr("Reminders and region", "Rappels et région")}>
              <GearIcon />
            </button>
          </>
        )}
      </div>
      {settings ? (
        <Settings s={s} />
      ) : s.events.length ? (
        <Timeline s={s} onlyFavs={onlyFavs} now={now} />
      ) : (
        <div class="empty arc-empty">
          {s.error ? tr("The schedule could not be downloaded.", "Le planning n'a pas pu être téléchargé.") : tr("Downloading the schedule…", "Téléchargement du planning…")}
        </div>
      )}
      <div class="arc-credit">
        {s.source === "metaforge"
          ? tr("Data: MetaForge · metaforge.app/arc-raiders (Embark unavailable)", "Données : MetaForge · metaforge.app/arc-raiders (Embark indisponible)")
          : tr("Data: Embark Studios · arcraiders.com", "Données : Embark Studios · arcraiders.com")}
        {" · "}
        {tr("Unofficial Edge, not affiliated with Embark Studios", "Edge non officiel, sans lien avec Embark Studios")}
      </div>
    </div>
  );
}

type Page = "raid" | "conditions";

export function ArcView() {
  useLang();
  const r = useRaid();
  const s = useArc();
  const live = inRaid(r);
  const active = live || inCamera(r);
  const [page, setPage] = useState<Page>(active ? "raid" : "conditions");
  const [settings, setSettings] = useState(false);
  // A match starts (or the camera comes out): show the raid page by itself (the player can go back to the conditions).
  const was = useRef(active);
  useEffect(() => {
    takeMatchStart(); // this Edge is on screen already: nothing for the island to open
    if (active && !was.current) {
      setPage("raid");
      setSettings(false);
    }
    was.current = active;
  }, [active]);

  const pages = (
    <div class="arc-tabs arc-pages">
      <button class={page === "raid" ? "on" : ""} onClick={() => setPage("raid")}>
        {live && <i class="arc-dot" />}
        {tr("Raid", "Raid")}
      </button>
      <button class={page === "conditions" ? "on" : ""} onClick={() => setPage("conditions")}>
        {tr("Conditions", "Conditions")}
      </button>
    </div>
  );

  if (page === "conditions") return <Conditions pages={pages} />;
  const status = !r || r.link === "closed" ? tr("Game not running", "Jeu fermé") : r.link === "busy" ? tr("Link busy", "Liaison occupée") : tr("Connected to the game", "Connecté au jeu");
  const options = s?.raid ?? { autoOpen: true, hidden: [] };
  if (settings)
    return (
      <div class="arc">
        <div class="arc-head">
          <button class="arc-round" onClick={() => setSettings(false)} aria-label={tr("Back", "Retour")}>
            <BackIcon />
          </button>
          <h1>{tr("Raid page", "Page Raid")}</h1>
        </div>
        <RaidSettings options={options} />
      </div>
    );
  return (
    <RaidView
      hidden={options.hidden}
      header={
        <div class="arc-head">
          {pages}
          <h1>{live ? tr("In raid", "En raid") : inCamera(r) ? tr("Camera", "Appareil photo") : tr("Raid", "Raid")}</h1>
          <span class={`arc-status${r?.link === "open" ? " ok" : ""}`}>{status}</span>
          <button class="arc-round" onClick={() => setSettings(true)} aria-label={tr("Raid page settings", "Réglages de la page Raid")}>
            <GearIcon />
          </button>
        </div>
      }
    />
  );
}