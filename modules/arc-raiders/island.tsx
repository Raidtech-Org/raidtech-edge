import { requestAddonTab, useAddons } from "../../apps/widget/src/addons.ts";
import { HUB_HTTP } from "../../apps/widget/src/hub.ts";
import type { AddonRegistration, IslandSpec } from "../../apps/widget/src/modules/types.ts";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { tr } from "../../apps/widget/src/i18n.ts";
import { CloseIcon } from "../../apps/widget/src/icons.tsx";
import { useEffect } from "preact/hooks";
import { REMIND_MS, ammoLevel, calmClass, countdown, dismiss, inRaid, isDown, takeMatchStart, useArc, useLite, useRaid, useReminder } from "./store.ts";
import { PartyIcon, ProximityIcon } from "./raidIcons.tsx";
import { ARC_ID, type ArcRaid } from "./types.ts";
import { pad3 } from "./ui.tsx";
import { conditionArt } from "./art.ts";

/** During a match, while another Edge is on screen: like the game's HUD, shield and health bars, the ammo card. */
function RaidPill({ r, onOpen, calm }: { r: ArcRaid; onOpen(): void; calm: string }) {
  const s = r.stats;
  const down = isDown(r);
  const pct = (v?: number) => `${Math.max(0, Math.min(100, v ?? 0))}%`;
  return (
    <div class={`arc-isl raid-isl${calm}${down ? " downed" : ""}`} role={down ? "alert" : "status"}>
      <button class="arc-isl-main" onClick={onOpen}>
        <span class="raid-isl-bars">
          <strong>{down ? tr("Downed", "À terre") : `${tr("Health", "Santé")} ${s.health ?? "–"}`}</strong>
          <span class="raid-isl-track shield">
            <span style={{ width: pct(s.shield) }} />
          </span>
          <span class="raid-isl-track health">
            <span style={{ width: pct(s.health) }} />
          </span>
        </span>
        {(s.partyOpen === 1 || s.proximityOpen === 1) && (
          <span class="raid-isl-voice" title={tr("Voice channel open", "Canal vocal ouvert")}>
            {s.partyOpen === 1 && <PartyIcon />}
            {s.proximityOpen === 1 && <ProximityIcon />}
          </span>
        )}
        <span class={`raid-isl-ammo ammo-${ammoLevel(r)}`}>
          <strong>{pad3(s.ammo)}</strong>
          <small>{pad3(s.ammoReserve)}</small>
        </span>
      </button>
    </div>
  );
}

/** The raid's HUD (bars, voice, ammo) inside the pill the hub draws (0.16+). */
function RaidInside({ open }: { open(): void }) {
  const r = useRaid();
  const calm = calmClass(useArc(), useLite());
  if (!r || !inRaid(r)) return null;
  const s = r.stats;
  const down = isDown(r);
  const pct = (v?: number) => `${Math.max(0, Math.min(100, v ?? 0))}%`;
  return (
    <div class={`arc-isl-in raid-isl${calm}${down ? " downed" : ""}`}>
      <button class="arc-isl-main" onClick={open}>
        <span class="raid-isl-bars">
          <strong>{down ? tr("Downed", "À terre") : `${tr("Health", "Santé")} ${s.health ?? "–"}`}</strong>
          <span class="raid-isl-track shield">
            <span style={{ width: pct(s.shield) }} />
          </span>
          <span class="raid-isl-track health">
            <span style={{ width: pct(s.health) }} />
          </span>
        </span>
        {(s.partyOpen === 1 || s.proximityOpen === 1) && (
          <span class="raid-isl-voice" title={tr("Voice channel open", "Canal vocal ouvert")}>
            {s.partyOpen === 1 && <PartyIcon />}
            {s.proximityOpen === 1 && <ProximityIcon />}
          </span>
        )}
        <span class={`raid-isl-ammo ammo-${ammoLevel(r)}`}>
          <strong>{pad3(s.ammo)}</strong>
          <small>{pad3(s.ammoReserve)}</small>
        </span>
      </button>
    </div>
  );
}

/**
 * The raid next to other islands (hub 0.16.5+, `slim`): shield (outside) and health (inside) as two rings around the
 * health, then the magazine. Downed: a red ring around a "!".
 */
function RaidSlim({ open }: { open(): void }) {
  const r = useRaid();
  const calm = calmClass(useArc(), useLite());
  if (!r || !inRaid(r)) return null;
  const s = r.stats;
  const down = isDown(r);
  const pct = (v?: number) => `${Math.max(0, Math.min(100, v ?? 0))}%`;
  return (
    <div class={`arc-isl-in raid-slim${calm}${down ? " downed" : ""}`}>
      <button class="arc-isl-main" onClick={open} aria-label={down ? tr("Downed", "À terre") : `${tr("Health", "Santé")} ${s.health ?? "–"}`}>
        <span class="raid-ring shield" style={{ "--v": pct(s.shield) }}>
          <span class="raid-ring health" style={{ "--v": pct(s.health) }}>
            <b>{down ? "!" : (s.health ?? "–")}</b>
          </span>
        </span>
        {!down && <strong class={`raid-slim-ammo ammo-${ammoLevel(r)}`}>{s.ammo ?? "–"}</strong>}
      </button>
    </div>
  );
}

/** A favorite condition next to other islands (hub 0.16.5+, `slim`): its icon in a ring emptying until it starts, the countdown. */
function ReminderSlim({ open }: { open(): void }) {
  const { reminder: e, now } = useReminder();
  if (!e) return null;
  const left = e.start - now;
  return (
    <div class={`arc-isl-in rem-slim${left <= 0 ? " started" : ""}`}>
      <button class="arc-isl-main" onClick={open} aria-label={e.label}>
        <span class="rem-ring" style={{ "--v": `${Math.max(0, Math.min(1, left / REMIND_MS)) * 100}%` }}>
          {e.icon ? <img src={HUB_HTTP + e.icon} alt="" draggable={false} /> : null}
        </span>
        {left > 0 && <strong class="rem-slim-time">{countdown(left)}</strong>}
      </button>
    </div>
  );
}

/** A favorite condition starting soon, inside the pill the hub draws (0.16+): its art, icon, name and countdown. */
function ReminderInside({ open }: { open(): void }) {
  const { reminder: e, now } = useReminder();
  if (!e) return null;
  const left = e.start - now;
  const art = conditionArt(e.name);
  return (
    <div class={`arc-isl-in${left <= 0 ? " started" : ""}`}>
      {art && <img class="arc-isl-art" src={art} alt="" draggable={false} />}
      <button class="arc-isl-main" onClick={open}>
        <span class="arc-isl-icon">{e.icon ? <img src={HUB_HTTP + e.icon} alt="" draggable={false} /> : null}</span>
        <span class="arc-isl-text">
          <strong>{e.label}</strong>
          <small>
            {e.map} · {left > 0 ? tr(`starts in ${countdown(left)}`, `commence dans ${countdown(left)}`) : tr("starting now", "commence maintenant")}
          </small>
        </span>
      </button>
      <button class="arc-isl-close" onClick={() => dismiss(e)} aria-label={tr("Close", "Fermer")}>
        <CloseIcon />
      </button>
    </div>
  );
}

/**
 * RaiderFlare's island as a description (Raidtech Edge Hub 0.16+: the hub draws the pill, places it, animates it and
 * arbitrates it with the other Edges; its add-ons describe their own islands). The raid in progress (a game island:
 * an alert while downed), else a favorite condition starting soon. Opens RaiderFlare by itself when a match starts.
 */
export function useArcIsland(): IslandSpec | null {
  const r = useRaid();
  const s = useArc();
  const { reminder: e, now } = useReminder();
  const { go } = useNav();
  const live = inRaid(r);
  useEffect(() => {
    if (live && takeMatchStart() && s?.raid.autoOpen !== false) go(ARC_ID);
  }, [live]);
  if (r && live) {
    const down = isDown(r);
    return {
      key: "raid",
      priority: down ? "alert" : "live",
      game: true,
      tone: down ? "danger" : undefined,
      title: down ? tr("Downed", "À terre") : `${tr("Health", "Santé")} ${r.stats.health ?? "–"}`,
      Custom: RaidInside,
      slim: { Custom: RaidSlim },
    };
  }
  if (!e) return null;
  return {
    key: `reminder-${e.name}-${e.start}`,
    priority: "info",
    notify: true,
    tone: e.start - now <= 0 ? "danger" : undefined,
    title: e.label,
    subtitle: e.map,
    // Squared by the hub (/icon/sq/): the host crops the picture round to fill.
    leading: e.icon ? { image: HUB_HTTP + e.icon.replace("/icon/", "/icon/sq/") } : undefined,
    onDismiss: () => dismiss(e),
    Custom: ReminderInside,
    slim: { Custom: ReminderSlim },
  };
}

/** The islands of RaiderFlare's add-ons (each draws nothing when it has nothing to say); onOpen gets the add-on's id. */
export function AddonIslands({ addons, onOpen }: { addons: AddonRegistration[]; onOpen(id: string): void }) {
  return (
    <>
      {addons.map((a) => (a.Island ? <a.Island key={a.id} onOpen={() => onOpen(a.id)} /> : null))}
    </>
  );
}

/** While another Edge is on screen: the raid in progress, else a favorite condition starting in a few minutes, else its add-ons' islands. */
export function ArcIsland({ onOpen }: { onOpen(): void }) {
  const r = useRaid();
  const s = useArc();
  const { reminder: e, now } = useReminder();
  const addons = useAddons(ARC_ID);
  const calm = calmClass(s, useLite());
  const live = inRaid(r);
  // A match starts while another Edge is shown: show this one, if the player wants it.
  useEffect(() => {
    if (live && takeMatchStart() && s?.raid.autoOpen !== false) onOpen();
  }, [live]);
  if (r && inRaid(r)) return <RaidPill r={r} onOpen={onOpen} calm={calm} />;
  if (!e)
    return (
      <AddonIslands
        addons={addons}
        onOpen={(id) => {
          requestAddonTab(ARC_ID, id);
          onOpen();
        }}
      />
    );
  const left = e.start - now;
  const art = conditionArt(e.name);
  return (
    <div class={`arc-isl${calm}${left <= 0 ? " started" : ""}${art ? " art" : ""}`} role="status">
      {/* The game's illustration of the condition, faint behind the text. */}
      {art && <img class="arc-isl-art" src={art} alt="" draggable={false} />}
      <button class="arc-isl-main" onClick={onOpen}>
        <span class="arc-isl-icon">{e.icon ? <img src={HUB_HTTP + e.icon} alt="" draggable={false} /> : null}</span>
        <span class="arc-isl-text">
          <strong>{e.label}</strong>
          <small>
            {e.map} · {left > 0 ? tr(`starts in ${countdown(left)}`, `commence dans ${countdown(left)}`) : tr("starting now", "commence maintenant")}
          </small>
        </span>
      </button>
      <button class="arc-isl-close" onClick={() => dismiss(e)} aria-label={tr("Close", "Fermer")}>
        <CloseIcon />
      </button>
    </div>
  );
}
