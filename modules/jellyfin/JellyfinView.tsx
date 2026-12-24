// EdgeFin's view: a top bar (pages, add-ons' tabs, the player chosen), and one page under it.
import { useEffect, useState } from "preact/hooks";
import { takeAddonTab, useAddons } from "../../apps/widget/src/addons.ts";
import { useLite } from "../../apps/widget/src/hooks.ts";
import { tr, useLang } from "../../apps/widget/src/i18n.ts";
import { BackIcon, CheckIcon, CloseIcon, DownIcon, GearIcon } from "../../apps/widget/src/icons.tsx";
import type { AddonFrameProps } from "../../apps/widget/src/modules/types.ts";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { EdgeFinIcon, TvIcon } from "./glyphs.tsx";
import { BrowsePage, DetailPage, HomePage } from "./LibraryPages.tsx";
import { NowPage } from "./NowPage.tsx";
import { LinkPage, ServerPage, SettingsPage } from "./SetupPages.tsx";
import { hereOf, jfAct, pic, targetOf, useHereError, useJellyfin } from "./store.ts";
import { HERE, JF_ID, type JfItem, type JfPlayer, type JfState } from "./types.ts";
import "./jellyfin.css";

type Page = "now" | "home" | "library" | "settings" | `addon:${string}`;

const SETTLE_MS = 4000;

const asked = (): Page | undefined => {
  const id = takeAddonTab(JF_ID);
  return id ? `addon:${id}` : undefined;
};

/** The players that can be driven; a tap picks where films play and what the remote drives. */
function PlayerPicker({ s, close }: { s: JfState; close(): void }) {
  const { toast } = useNav();
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, []);
  const pick = (p: JfPlayer) => {
    jfAct("target", { player: p.deviceId }).catch((e: Error) => toast(e.message, "error"));
    close();
  };
  return (
    <div class="jf-veil" onClick={close}>
      <dialog open class="jf-sheet" aria-label={tr("Play on", "Lire sur")} onClick={(e) => e.stopPropagation()}>
        <header class="jf-panel-head">
          <h2>{tr("Play on", "Lire sur")}</h2>
          <button class="jf-key small" onClick={close} aria-label={tr("Close", "Fermer")}>
            <CloseIcon />
          </button>
        </header>
        <div class="jf-servers">
          {[hereOf(s), ...s.players].map((p) => (
            <button key={p.id} class={`jf-server player${p.deviceId === s.target ? " on" : ""}`} aria-pressed={p.deviceId === s.target} onClick={() => pick(p)}>
              <strong>{p.device}</strong>
              <small>{[p.client, p.now?.title].filter(Boolean).join(" · ")}</small>
              {p.deviceId === s.target && <CheckIcon />}
            </button>
          ))}
          {!s.players.length && (
            <p class="jf-soft">{tr("To play somewhere else, open a Jellyfin app (TV, browser, MPV Shim) signed in to this server: it shows up here.", "Pour lire ailleurs, ouvre une app Jellyfin (télé, navigateur, MPV Shim) connectée à ce serveur : elle apparaît ici.")}</p>
          )}
        </div>
      </dialog>
    </div>
  );
}

/** What an add-on's page is drawn in: EdgeFin's stage, its hints as buttons. */
function AddonFrame({ hints, right, children }: AddonFrameProps) {
  return (
    <div class="jf-addon">
      {(hints?.length || right) && (
        <header class="jf-addon-bar">
          {right}
          {hints?.map((h) => (
            <button key={h.label} class={`jf-btn${h.on ? " on" : ""}`} disabled={h.disabled} onClick={h.onPress}>
              {h.icon}
              {h.label}
            </button>
          ))}
        </header>
      )}
      {children}
    </div>
  );
}

export function JellyfinView() {
  useLang();
  const s = useJellyfin();
  const lite = useLite();
  const hereError = useHereError();
  const problem = s?.error ?? hereError;
  const addons = useAddons(JF_ID);
  const player = targetOf(s);
  const now = player?.now;
  // What plays, else home; settled by the first touch, or once the PC has had time to say what plays.
  const [chosen, setPage] = useState<Page | undefined>(asked);
  const page: Page = chosen ?? (now ? "now" : "home");
  const known = !!s;
  useEffect(() => {
    if (chosen || !known) return;
    const t = setTimeout(() => setPage(page), SETTLE_MS);
    return () => clearTimeout(t);
  }, [chosen, known, page]);
  const [trail, setTrail] = useState<JfItem[]>([]);
  const [picking, setPicking] = useState(false);
  // An add-on's tab asked for while this Edge is on screen (useAddons re-renders on the request).
  useEffect(() => {
    const a = asked();
    if (a) go(a);
  });
  const go = (p: Page | undefined) => {
    setTrail([]);
    setPage(p);
  };
  const open = (i: JfItem) => setTrail((t) => [...t, i]);
  const item = trail.at(-1);

  const tabs: { id: Page; label: string }[] = [
    { id: "now", label: tr("Now playing", "En lecture") },
    { id: "home", label: tr("Home", "Accueil") },
    { id: "library", label: tr("Library", "Bibliothèque") },
    ...addons.map((a) => ({ id: `addon:${a.id}` as Page, label: a.tab.label() })),
  ];
  const addon = page.startsWith("addon:") ? addons.find((a) => `addon:${a.id}` === page) : undefined;
  // The add-on was removed while its tab was on screen.
  useEffect(() => {
    if (page.startsWith("addon:") && !addon) setPage("home");
  }, [page, addon]);

  const ready = s?.setup === "ok";
  // Signed out: once signed in again, open as the first time.
  useEffect(() => {
    if (s && !ready && chosen && !chosen.startsWith("addon:")) go(undefined);
  }, [ready, chosen]);
  // An add-on works without the server (starting the player, say); the other pages need it.
  const body = () => {
    if (!s) return <div class="jf-empty">{tr("Waiting for the hub…", "En attente du hub…")}</div>;
    if (addon) return <addon.View Frame={AddonFrame} />;
    if (s.setup === "server") return <ServerPage s={s} />;
    if (s.setup === "link") return <LinkPage s={s} />;
    if (page === "settings") return <SettingsPage s={s} />;
    if (item) return <DetailPage key={item.id} item={item} open={open} onPlayed={() => go("now")} hasPlayer={!!player} />;
    if (page === "library") return <BrowsePage open={open} />;
    if (page === "now" && player && now) return <NowPage player={player} n={now} settings={s.settings} here={player.deviceId === HERE ? s.here : undefined} />;
    return (
      <HomePage
        open={open}
        onPlayed={() => go("now")}
        idle={page !== "now" ? undefined : player?.deviceId === HERE ? tr("Nothing playing on this screen", "Rien en lecture sur cet écran") : player ? tr(`Nothing playing on ${player.device}`, `Rien en lecture sur ${player.device}`) : tr("No player open", "Aucun lecteur ouvert")}
      />
    );
  };
  const art = ready && !addon && page !== "settings" ? pic(item ? (item.thumb ?? undefined) : page === "now" ? now?.backdrop : undefined) : undefined;

  return (
    <div class={`jf-root${lite ? " calm" : ""}`} onPointerDownCapture={() => chosen ?? setPage(page)}>
      {art && <div key={art} class="jf-art" style={{ backgroundImage: `url("${art}")` }} aria-hidden="true" />}
      <header class="jf-top">
        {item ? (
          <button class="jf-key small" onClick={() => setTrail((t) => t.slice(0, -1))} aria-label={tr("Back", "Retour")}>
            <BackIcon />
          </button>
        ) : (
          <span class="jf-brand" aria-hidden="true">
            <EdgeFinIcon />
          </span>
        )}
        {(ready || addons.length > 0) && (
          <nav class="jf-seg" role="tablist" aria-label="EdgeFin">
            {(ready ? tabs : [{ id: (addon ? "home" : page) as Page, label: tr("Server", "Serveur") }, ...tabs.slice(3)]).map((t) => (
              <button key={t.id} role="tab" aria-selected={page === t.id} class={page === t.id ? "on" : ""} onClick={() => go(t.id)}>
                {t.label}
              </button>
            ))}
          </nav>
        )}
        <span class="jf-top-right">
          {ready && problem && <span class="jf-problem" role="alert">{problem}</span>}
          {ready && (
            <button class="jf-btn jf-player" onClick={() => setPicking(true)} aria-haspopup="dialog">
              <TvIcon />
              <span>{player?.device ?? tr("No player", "Aucun lecteur")}</span>
              <DownIcon />
            </button>
          )}
          {ready && (
            <button class={`jf-key small${page === "settings" ? " on" : ""}`} aria-pressed={page === "settings"} onClick={() => go(page === "settings" ? "home" : "settings")} aria-label={tr("Settings", "Réglages")}>
              <GearIcon />
            </button>
          )}
        </span>
      </header>
      <main class="jf-stage" key={item ? `item-${item.id}` : page}>
        {body()}
      </main>
      {picking && s && <PlayerPicker s={s} close={() => setPicking(false)} />}
    </div>
  );
}
