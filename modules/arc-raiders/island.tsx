import { HUB_HTTP } from "../../apps/widget/src/hub.ts";
import { tr } from "../../apps/widget/src/i18n.ts";
import { CloseIcon } from "../../apps/widget/src/icons.tsx";
import { useEffect } from "preact/hooks";
import { ammoLevel, calmClass, countdown, dismiss, inRaid, isDown, takeMatchStart, useArc, useLite, useRaid, useReminder } from "./store.ts";
import { PartyIcon, ProximityIcon } from "./raidIcons.tsx";
import type { ArcRaid } from "./types.ts";
import { pad3 } from "./ui.tsx";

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

/** While another Edge is on screen: the raid in progress, else a favorite condition starting in a few minutes. */
export function ArcIsland({ onOpen }: { onOpen(): void }) {
  const r = useRaid();
  const s = useArc();
  const { reminder: e, now } = useReminder();
  const calm = calmClass(s, useLite());
  const live = inRaid(r);
  // A match starts while another Edge is shown: show this one, if the player wants it.
  useEffect(() => {
    if (live && takeMatchStart() && s?.raid.autoOpen !== false) onOpen();
  }, [live]);
  if (r && inRaid(r)) return <RaidPill r={r} onOpen={onOpen} calm={calm} />;
  if (!e) return null;
  const left = e.start - now;
  return (
    <div class={`arc-isl${calm}${left <= 0 ? " started" : ""}`} role="status">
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
