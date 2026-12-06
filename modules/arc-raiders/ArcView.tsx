// RaiderFlare, the ARC Raiders Edge, drawn after the game's menus: a Raid page (live from the game) and a Conditions page
// (map conditions for the next hours), each with its settings.
import { createContext } from "preact";
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import { takeAddonTab, useAddons } from "../../apps/widget/src/addons.ts";
import type { AddonFrameProps } from "../../apps/widget/src/modules/types.ts";
import { useNow } from "../../apps/widget/src/hooks.ts";
import { HUB_HTTP } from "../../apps/widget/src/hub.ts";
import { tr, useLang } from "../../apps/widget/src/i18n.ts";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { Icon, MapsView, Relief, Ring, Star } from "./MapsView.tsx";
import { ArcBackdrop } from "./RadarBackdrop.tsx";
import { DisplaySection, RaidSettings, RaidView } from "./RaidView.tsx";
import { REGION_NAMES, arcRequest, calmClass, clock, inCamera, inRaid, span, takeMatchStart, useArc, useLite, useRaid } from "./store.ts";
import { AddonIslands } from "./island.tsx";
import { ARC_ID, ARC_REGIONS, favEvent, favMap, isFavorite, type ArcEvent, type ArcState } from "./types.ts";
import { BackIcon, BellIcon, Hints, ListIcon, MapIcon, RefreshIcon, Row, Section, SettingsPage, SlidersIcon, StarIcon, Tag, Toggle, Top, type Tab } from "./ui.tsx";
import "./arc.css";

/** Hours shown ahead (the hour in progress included). */
const HOURS = 12;

type Page = "raid" | "conditions" | `addon:${string}`;

/** The add-on tab asked for (Store "Open", an add-on's island), if any: read once. */
const requestedPage = (): Page | undefined => {
  const id = takeAddonTab(ARC_ID);
  return id ? `addon:${id}` : undefined;
};

const raiderFlareCredit = () =>
  tr("RaiderFlare, an unofficial Edge for ARC Raiders, not affiliated with Embark Studios", "RaiderFlare, Edge non officiel pour ARC Raiders, sans lien avec Embark Studios");

/** What the frame of an add-on tab needs from ArcView (a context so that Frame keeps one identity across renders). */
interface FrameState {
  root: string;
  tabs: Tab[];
  current: string;
  go(id: string): void;
}
const FrameContext = createContext<FrameState | null>(null);

/** RaiderFlare's frame around an add-on's page: the backdrop, the top bar with the tabs, the hints bar. */
function AddonFrame({ hints, right, children }: AddonFrameProps) {
  const f = useContext(FrameContext);
  if (!f) return null;
  return (
    <div class={f.root}>
      <ArcBackdrop />
      <Top tabs={f.tabs} current={f.current} onTab={f.go} right={right} />
      {children}
      <Hints hints={hints ?? []} right={right ? undefined : raiderFlareCredit()} />
    </div>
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

  if (!slots.size)
    return (
      <div class="ar-empty">
        {onlyFavs
          ? tr("No favorite in the next hours. Tap a condition to get a reminder.", "Aucun favori dans les prochaines heures. Touche une condition pour avoir un rappel.")
          : tr("Nothing scheduled for now.", "Rien de prévu pour le moment.")}
      </div>
    );

  // Same pieces as the map view: the relief behind, one cream card per hour with a dark top, rows with rings.
  return (
    <div class="ar-maps ar-hours">
      <Relief />
      <i class="ar-glow" />
      <div class="ar-hours-row">
        {[...slots.entries()].map(([start, list]) => {
          const live = start === 0;
          const ends = Math.min(...list.map((e) => e.end));
          return (
            <section key={start} class={`ar-card ar-hour-card${live ? " live" : ""}`}>
              <div class="ar-card-top">
                <Relief />
                <span class="ar-hour-when">
                  <i class="ar-dest-dot" />
                  <strong>{live ? tr("Now", "En cours") : clock(start)}</strong>
                </span>
                <small>{live ? tr(`ends in ${span(ends - now)}`, `fin dans ${span(ends - now)}`) : tr(`in ${span(start - now)}`, `dans ${span(start - now)}`)}</small>
              </div>
              <div class="ar-card-list">
                {list.map((e) => (
                  <button key={`${e.mapId}|${e.name}`} class="ar-card-row" onClick={() => toggle(e)}>
                    <span class="ar-card-icon">
                      <Icon e={e} />
                    </span>
                    <span class="ar-card-text">
                      <strong>{e.label}</strong>
                      <small>{e.map}</small>
                    </span>
                    {e.category === "major" && <Tag kind="red">{tr("Major", "Majeure")}</Tag>}
                    {live && <Ring e={e} now={now} />}
                    <Star on={isFavorite(s.favorites, e)} />
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function ConditionsSettings({ s }: { s: ArcState }) {
  const { toast } = useNav();
  const fail = (err: Error) => toast(err.message, "error");
  const i = Math.max(0, ARC_REGIONS.indexOf(s.region));
  const region = (step: number) => arcRequest("set-region", { region: ARC_REGIONS[(i + step + ARC_REGIONS.length) % ARC_REGIONS.length] }).catch(fail);
  const toggle = (key: string, label: string) => {
    const on = s.favorites.includes(key);
    return <Toggle key={key} label={label} on={on} onPress={() => arcRequest("favorite", { key, on: !on }).catch(fail)} />;
  };
  return (
    <SettingsPage
      side={
        <>
          <Section title={tr("Region", "Région")}>
            <Row label={tr("Servers you play on (conditions follow their peak hours)", "Serveurs où tu joues (les conditions suivent leurs heures de pointe)")} value={REGION_NAMES[s.region]?.() ?? s.region} onPrev={() => region(-1)} onNext={() => region(1)} />
          </Section>
          <Section title={tr("Favorite maps", "Cartes favorites")}>
            <p class="ar-note">{tr("Every condition on these maps gets a reminder 5 minutes before it starts.", "Chaque condition sur ces cartes a un rappel 5 minutes avant de commencer.")}</p>
            <div class="ar-toggles">{s.maps.map((m) => toggle(favMap(m.id), m.label))}</div>
          </Section>
        </>
      }
      main={
        <>
        <Section title={tr("Favorite conditions", "Conditions favorites")}>
          <p class="ar-note">{tr("A reminder 5 minutes before, on any map.", "Un rappel 5 minutes avant, sur n'importe quelle carte.")}</p>
          <div class="ar-toggles">{s.names.map((n) => toggle(favEvent(n.id), n.label))}</div>
        </Section>
        <DisplaySection options={s.raid} />
        </>
      }
    />
  );
}

const credit = (s: ArcState) =>
  `${s.source === "metaforge" ? tr("Data: MetaForge (Embark unavailable)", "Données : MetaForge (Embark indisponible)") : tr("Data: Embark Studios", "Données : Embark Studios")} · ${tr("ARC: arctracker.io, RaidTheory", "ARC : arctracker.io, RaidTheory")} · ${tr("unofficial Edge for ARC Raiders", "Edge non officiel pour ARC Raiders")}`;

export function ArcView() {
  useLang();
  const r = useRaid();
  const s = useArc();
  const now = useNow(15_000).getTime();
  const { toast } = useNav();
  const live = inRaid(r);
  const active = live || inCamera(r);
  const addons = useAddons(ARC_ID);
  const [page, setPage] = useState<Page>(() => requestedPage() ?? (active ? "raid" : "conditions"));
  const [settings, setSettings] = useState(false);
  const [onlyFavs, setOnlyFavs] = useState(false);
  const [byHour, setByHour] = useState(false);
  const [busy, setBusy] = useState(false);
  const calm = calmClass(s, useLite());
  const root = `ar${calm}`;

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

  // An add-on tab asked for while this Edge is on screen (useAddons re-renders on the request).
  useEffect(() => {
    const asked = requestedPage();
    if (asked) {
      setPage(asked);
      setSettings(false);
    }
  });

  const tabs: Tab[] = [
    { id: "raid", label: tr("Raid", "Raid"), dot: live },
    { id: "conditions", label: tr("Map conditions", "Conditions des cartes") },
    ...addons.map((a) => ({ id: `addon:${a.id}`, label: a.tab.label() })),
  ];
  const go = (id: string) => {
    setPage(id as Page);
    setSettings(false);
  };
  // While RaiderFlare is on screen the shell hides its island: its add-ons' islands sit in the top bar instead, unless
  // the hub draws them over this Edge too (0.16.14+: the add-ons that describe theirs).
  const inHub = !!window.RaidtechEdge?.addonIslandsInParent;
  const islands = <AddonIslands addons={inHub ? addons.filter((a) => !a.useIsland) : addons} onOpen={(id) => go(`addon:${id}`)} />;

  const addon = page.startsWith("addon:") ? addons.find((a) => `addon:${a.id}` === page) : undefined;
  if (addon)
    return (
      <FrameContext.Provider value={{ root, tabs, current: page, go }}>
        <addon.View Frame={AddonFrame} inRaid={live} />
      </FrameContext.Provider>
    );

  const link =
    !r || r.link === "closed"
      ? ["off", tr("Game not running", "Jeu fermé")]
      : r.link === "busy"
        ? ["busy", tr("Link busy", "Liaison occupée")]
        : ["on", tr("Connected to the game", "Connecté au jeu")];
  const linkBadge = (
    <span class={`ar-link ${link[0]}`}>
      <i />
      {link[1]}
    </span>
  );

  if (page === "raid") {
    const options = s?.raid ?? { autoOpen: true, hidden: [], animations: true, radar: true };
    if (settings)
      return (
        <div class={root}>
        <ArcBackdrop />
          <Top onBack={() => setSettings(false)} title={tr("Raid page", "Page Raid")} right={linkBadge} />
          <RaidSettings options={options} />
          <Hints hints={[{ icon: <BackIcon />, label: tr("Back", "Retour"), onPress: () => setSettings(false) }]} />
        </div>
      );
    return (
      <RaidView
        hidden={options.hidden}
        calm={calm}
        top={<Top tabs={tabs} current="raid" onTab={go} right={<>{islands}{linkBadge}</>} />}
        hints={<Hints hints={[{ icon: <SlidersIcon />, label: tr("Settings", "Réglages"), onPress: () => setSettings(true) }]} right={raiderFlareCredit()} />}
      />
    );
  }

  const updated = s?.error
    ? tr(`Not updated: ${s.error}`, `Pas à jour : ${s.error}`)
    : s?.fetchedAt
      ? `${REGION_NAMES[s.region]?.() ?? s.region} · ${tr("updated", "mis à jour à")} ${clock(s.fetchedAt)}`
      : tr("Downloading the schedule…", "Téléchargement du planning…");
  const right = <span class={`ar-updated${s?.error ? " error" : ""}`}>{updated}</span>;

  if (settings && s)
    return (
      <div class={root}>
        <ArcBackdrop />
        <Top onBack={() => setSettings(false)} title={tr("Reminders", "Rappels")} right={right} />
        <ConditionsSettings s={s} />
        <Hints hints={[{ icon: <BackIcon />, label: tr("Back", "Retour"), onPress: () => setSettings(false) }]} right={credit(s)} />
      </div>
    );

  const reload = () => {
    setBusy(true);
    arcRequest("refresh")
      .then((x) => x.error && toast(x.error, "error"), (err: Error) => toast(err.message, "error"))
      .finally(() => setBusy(false));
  };

  return (
    <div class={root}>
        <ArcBackdrop />
      <Top tabs={tabs} current="conditions" onTab={go} right={<>{islands}{right}</>} />
      {!s ? (
        <div class="ar-empty">{tr("Loading…", "Chargement…")}</div>
      ) : s.events.length ? (
        byHour ? (
          <Timeline s={s} onlyFavs={onlyFavs} now={now} />
        ) : (
          <MapsView s={s} now={now} onHours={() => setByHour(true)} />
        )
      ) : (
        <div class="ar-empty">{s.error ? tr("The schedule could not be downloaded.", "Le planning n'a pas pu être téléchargé.") : tr("Downloading the schedule…", "Téléchargement du planning…")}</div>
      )}
      <Hints
        hints={[
          { icon: byHour ? <MapIcon /> : <ListIcon />, label: byHour ? tr("Map view", "Vue carte") : tr("List view", "Vue liste"), onPress: () => setByHour(!byHour) },
          ...(byHour
            ? [{ icon: <StarIcon filled={onlyFavs} />, label: onlyFavs ? tr("Favorites only", "Favoris seulement") : tr("All conditions", "Toutes les conditions"), on: onlyFavs, onPress: () => setOnlyFavs(!onlyFavs) }]
            : []),
          { icon: <RefreshIcon />, label: tr("Refresh", "Actualiser"), disabled: busy, onPress: reload },
          { icon: <BellIcon />, label: tr("Reminders", "Rappels"), onPress: () => setSettings(true) },
        ]}
        right={s ? credit(s) : undefined}
      />
    </div>
  );
}
