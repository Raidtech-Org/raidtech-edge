// The raid page: vitals, ammo, carry load and compass from the game, its keys (flashlight, map, inventory, voice,
// HUD, ping, emote loudness) and the eight equipped emotes. Data from the game's Stream Deck pipe (hub: gamelink.ts).
import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { tr } from "../../apps/widget/src/i18n.ts";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { BackpackIcon, FlashlightIcon, HudIcon, LoudnessIcon, MapIcon, PartyIcon, PingIcon, ProximityIcon } from "./raidIcons.tsx";
import { inRaid, isDown, raidAction, raidEmote, useRaid } from "./store.ts";
import { PLAYER, VOICE, type ArcRaid } from "./types.ts";

/** Known emotes (the game sends its internal names). */
const EMOTES: Record<string, [string, string]> = {
  DontShoot: ["Don't shoot", "Ne tire pas"],
  Sorry: ["Sorry", "Désolé"],
  No: ["No", "Non"],
  Yes: ["Yes", "Oui"],
  CantHearYou: ["Can't hear you", "Je t'entends pas"],
  JustStop: ["Just stop", "Arrête"],
  Greet: ["Hello", "Salut"],
  Thank: ["Thanks", "Merci"],
  Thanks: ["Thanks", "Merci"],
  Dance: ["Dance", "Danse"],
  TeamUp: ["Team up", "On fait équipe"],
  Wave: ["Wave", "Coucou"],
};

/** "CantHearYou_00" → "Can't hear you" (known) or "Cant Hear You" (spaced). */
export function emoteName(raw: string) {
  const base = raw.replace(/_\d+$/, "");
  const known = EMOTES[base];
  if (known) return tr(known[0], known[1]);
  return base.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
}

const ignore = () => {};

function Bar({ label, value, max = 100, kind, text }: { label: string; value?: number; max?: number; kind: string; text?: string }) {
  const v = value ?? 0;
  const pct = Math.max(0, Math.min(100, (v / max) * 100));
  return (
    <div class={`raid-bar ${kind}${value === undefined ? " unknown" : ""}`}>
      <span class="raid-bar-label">{label}</span>
      <span class="raid-bar-track">
        <span class="raid-bar-fill" style={{ width: `${pct}%` }} />
      </span>
      <strong class="raid-bar-value">{value === undefined ? "–" : (text ?? v)}</strong>
    </div>
  );
}

const DIRS: [number, string, string][] = [
  [0, "N", "N"],
  [45, "NE", "NE"],
  [90, "E", "E"],
  [135, "SE", "SE"],
  [180, "S", "S"],
  [225, "SW", "SO"],
  [270, "W", "O"],
  [315, "NW", "NO"],
];

/** Heading strip: 120° around where the player looks. */
function Compass({ facing }: { facing?: number }) {
  const deg = facing === undefined ? undefined : (facing * 360) / 256;
  const ticks: ComponentChildren[] = [];
  if (deg !== undefined) {
    for (let a = Math.ceil((deg - 60) / 15) * 15; a <= deg + 60; a += 15) {
      const n = ((a % 360) + 360) % 360;
      const dir = DIRS.find((d) => d[0] === n);
      ticks.push(
        <span key={a} class={`raid-tick${dir ? " major" : ""}${n === 0 ? " north" : ""}`} style={{ left: `${((a - deg + 60) / 120) * 100}%` }}>
          {dir && <b>{tr(dir[1], dir[2])}</b>}
        </span>,
      );
    }
  }
  return (
    <div class="raid-compass">
      <div class="raid-compass-strip" aria-hidden="true">
        {ticks}
        <i class="needle" />
      </div>
      <strong>{deg === undefined ? "–" : `${Math.round(deg) % 360}°`}</strong>
    </div>
  );
}

function voiceClass(state?: number, open?: number) {
  if (state === VOICE.talking) return " talking";
  if (open === 1) return " on";
  if (state === VOICE.muted || state === VOICE.blocked || state === VOICE.inputFailure) return " off";
  return "";
}

function Key({ icon, label, sub, on, cls = "", onPress }: { icon: ComponentChildren; label: string; sub?: string; on?: boolean; cls?: string; onPress(): void }) {
  return (
    <button class={`raid-key${on ? " on" : ""}${cls}`} onClick={onPress} aria-pressed={on}>
      {icon}
      <span>
        <strong>{label}</strong>
        {sub && <small>{sub}</small>}
      </span>
    </button>
  );
}

/** Push to talk: the game's channel is open while the key is held. */
function TalkKey({ action, icon, label, cls }: { action: string; icon: ComponentChildren; label: string; cls: string }) {
  const down = useRef(false);
  const { toast } = useNav();
  const release = () => {
    if (!down.current) return;
    down.current = false;
    raidAction(action, "up").catch(ignore);
  };
  useEffect(() => release, []);
  return (
    <button
      class={`raid-key talk${cls}`}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        down.current = true;
        raidAction(action, "down").catch((err: Error) => toast(err.message, "error"));
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      {icon}
      <span>
        <strong>{label}</strong>
        <small>{tr("hold to talk", "maintenir pour parler")}</small>
      </span>
    </button>
  );
}

function Status({ r }: { r: ArcRaid }) {
  const st = r.stats.playerStatus;
  if (isDown(r))
    return (
      <div class="raid-status downed" role="alert">
        <strong>{tr("Downed", "À terre")}</strong>
        <Bar label={tr("Bleeding out", "Hémorragie")} value={r.stats.health} kind="bleed" />
      </div>
    );
  if (st === PLAYER.dead || st === PLAYER.defeated)
    return (
      <div class="raid-status dead" role="status">
        <strong>{st === PLAYER.dead ? tr("Dead", "Mort") : tr("Out of the match", "Éliminé")}</strong>
      </div>
    );
  return null;
}

const HUD = () => [tr("Full HUD", "HUD complet"), tr("Crosshair and prompts", "Viseur et actions"), tr("Crosshair only", "Viseur seul"), tr("Hidden", "Masqué")];
const LOUD = () => [tr("Auto", "Auto"), tr("Loud", "Fort"), tr("Subtle", "Discret")];

function Waiting({ r, header }: { r: ArcRaid | undefined; header: ComponentChildren }) {
  const text =
    !r || r.link === "closed"
      ? [tr("ARC Raiders is not running", "ARC Raiders n'est pas lancé"), tr("Your health, ammo and keys show up here as soon as you are in a raid.", "Ta santé, tes munitions et tes touches s'affichent ici dès que tu es en raid.")]
      : r.link === "busy"
        ? [
            tr("Another app is using the game link", "Une autre application utilise la liaison du jeu"),
            tr("The game talks to one app at a time (Embark's Stream Deck plugin, RaidMate…). Close it and this page connects by itself.", "Le jeu ne parle qu'à une application à la fois (plugin Stream Deck d'Embark, RaidMate…). Ferme-la et cette page se connecte toute seule."),
          ]
        : [tr("Not in a raid", "Pas en raid"), tr("Deploy and this page fills in by itself.", "Lance un raid et cette page se remplit toute seule.")];
  return (
    <div class="raid">
      {header}
      <div class="empty raid-wait">
        <strong>{text[0]}</strong>
        <span>{text[1]}</span>
      </div>
    </div>
  );
}

export function RaidView({ header }: { header: ComponentChildren }) {
  const r = useRaid();
  const { toast } = useNav();
  if (!r || !inRaid(r)) return <Waiting r={r} header={header} />;

  const s = r.stats;
  const press = (action: string) => () => raidAction(action, "press").catch((err: Error) => toast(err.message, "error"));
  const load = s.encumbrance;
  const emotes = r.emotes.length ? r.emotes : [];

  return (
    <div class={`raid${isDown(r) ? " is-down" : ""}${(s.flashBlindness ?? 0) > 0 ? " blinded" : ""}`}>
      {header}
      <div class="raid-grid">
        <section class="raid-card raid-vitals">
          <Status r={r} />
          {!isDown(r) && <Bar label={tr("Health", "Santé")} value={s.health} kind="health" />}
          <Bar label={tr("Shield", "Bouclier")} value={s.shield} kind="shield" />
          <Bar label={tr("Stamina", "Endurance")} value={s.stamina} kind="stamina" />
          <Bar
            label={tr("Carry load", "Poids porté")}
            value={load === undefined ? undefined : Math.min(load, 255)}
            max={100}
            kind={`load${(load ?? 0) > 100 ? " over" : ""}`}
            text={load === undefined ? undefined : `${load >= 255 ? "255+" : load}%`}
          />
        </section>

        <section class="raid-card raid-mid">
          <div class="raid-ammo">
            <span>{tr("Ammo", "Munitions")}</span>
            <strong class={s.ammo === 0 ? "empty-mag" : ""}>{s.ammo ?? "–"}</strong>
            <small>/ {s.ammoReserve ?? "–"}</small>
          </div>
          <Compass facing={s.facing} />
        </section>

        <section class="raid-card raid-keys">
          <Key icon={<FlashlightIcon on={s.flashlight === 1} />} label={tr("Flashlight", "Lampe")} on={s.flashlight === 1} onPress={press("flashlight")} />
          <Key icon={<MapIcon />} label={tr("Map", "Carte")} onPress={press("map")} />
          <Key icon={<BackpackIcon />} label={tr("Inventory", "Inventaire")} onPress={press("inventory")} />
          <TalkKey action="party-talk" icon={<PartyIcon />} label={tr("Party", "Groupe")} cls={voiceClass(s.partyVoice, s.partyOpen)} />
          <TalkKey action="proximity-talk" icon={<ProximityIcon />} label={tr("Proximity", "Proximité")} cls={voiceClass(s.proximityVoice, s.proximityOpen)} />
          <Key icon={<HudIcon />} label="HUD" sub={HUD()[s.hud ?? 0]} onPress={press("hud")} />
          <Key icon={<PingIcon />} label={tr("Pings", "Pings")} sub={s.pingAudience === 1 ? tr("Everybody", "Tout le monde") : tr("Squad", "Escouade")} onPress={press("ping-audience")} />
          <Key icon={<LoudnessIcon />} label={tr("Emotes", "Emotes")} sub={LOUD()[s.emoteLoudness ?? 0]} onPress={press("emote-loudness")} />
        </section>

        <section class="raid-card raid-emotes">
          {Array.from({ length: 8 }, (_, i) => {
            const e = emotes[i];
            return (
              <button key={i} class="raid-emote" disabled={!e} onClick={() => raidEmote(i).catch((err: Error) => toast(err.message, "error"))}>
                <small>{i + 1}</small>
                {e ? emoteName(e) : tr("Empty", "Vide")}
              </button>
            );
          })}
        </section>
      </div>
    </div>
  );
}
