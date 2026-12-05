// The raid page: vitals, ammo and carry load from the game, its keys (flashlight, map, inventory, voice,
// HUD, ping, emote loudness) and the eight equipped emotes. Data from the game's Stream Deck pipe (hub: gamelink.ts).
import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { locale, tr } from "../../apps/widget/src/i18n.ts";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { BackpackIcon, FlashlightIcon, HudIcon, LoudnessIcon, MapIcon, PartyIcon, PingIcon, ProximityIcon } from "./raidIcons.tsx";
import { ammoLevel, arcRequest, inCamera, inRaid, isDown, isLatched, raidAction, raidDial, raidEmote, setLatched, useRaid } from "./store.ts";
import { PLAYER, RAID_KEYS, VOICE, type ArcRaid, type RaidKey, type RaidOptions } from "./types.ts";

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

/** Under this, a touch is a tap: the channel stays open until the next tap. Longer: push to talk. */
const TAP_MS = 350;

/** Voice key: tap to open or close the channel, hold to talk while held. */
function TalkKey({ action, icon, label, cls }: { action: string; icon: ComponentChildren; label: string; cls: string }) {
  const press = useRef<{ at: number; wasLatched: boolean } | null>(null);
  const { toast } = useNav();
  const fail = (err: Error) => toast(err.message, "error");
  const latched = isLatched(action);

  const release = (cancel = false) => {
    const p = press.current;
    if (!p) return;
    press.current = null;
    if (p.wasLatched) {
      setLatched(action, false);
      raidAction(action, "up").catch(ignore);
    } else if (!cancel && Date.now() - p.at < TAP_MS) {
      setLatched(action, true); // tapped: stays open
    } else {
      raidAction(action, "up").catch(ignore);
    }
  };
  // Leaving the page in the middle of a hold lets go; an open channel stays open.
  useEffect(() => () => release(true), []);

  return (
    <button
      class={`raid-key talk${latched ? " latched" : ""}${cls}`}
      aria-pressed={latched}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        const wasLatched = isLatched(action);
        press.current = { at: Date.now(), wasLatched };
        if (!wasLatched) raidAction(action, "down").catch(fail);
      }}
      onPointerUp={() => release()}
      onPointerCancel={() => release(true)}
      onLostPointerCapture={() => release(true)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {icon}
      <span>
        <strong>{label}</strong>
        <small>{latched ? tr("open · tap to close", "ouvert · toucher pour couper") : tr("tap: on · hold: talk", "toucher : activer · maintenir : parler")}</small>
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

/** Names of the keys that can be hidden, in the raid page's order. */
export const KEY_NAMES: Record<RaidKey, () => string> = {
  flashlight: () => tr("Flashlight", "Lampe"),
  map: () => tr("Map", "Carte"),
  inventory: () => tr("Inventory", "Inventaire"),
  "party-talk": () => tr("Party voice", "Vocal de groupe"),
  "proximity-talk": () => tr("Proximity voice", "Vocal de proximité"),
  hud: () => "HUD",
  "ping-audience": () => tr("Ping audience", "Destinataires des pings"),
  "emote-loudness": () => tr("Emote loudness", "Volume des emotes"),
  emotes: () => tr("Emotes", "Emotes"),
};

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

/** −/+ of the camera's dial: one notch per tap, then quicker while held. */
function DialKey({ delta, label }: { delta: number; label: string }) {
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const { toast } = useNav();
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  const turn = () => raidDial(delta).catch((err: Error) => {
    stop();
    toast(err.message, "error");
  });
  return (
    <button
      class="raid-dial"
      aria-label={label}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        turn();
        const repeat = (wait: number) => {
          timer.current = setTimeout(() => {
            turn();
            repeat(Math.max(60, wait * 0.8));
          }, wait);
        };
        repeat(400);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onContextMenu={(e) => e.preventDefault()}
    >
      {delta < 0 ? "−" : "+"}
    </button>
  );
}

const LENS = () => [tr("Focal length", "Focale"), tr("Focus", "Mise au point"), tr("Aperture", "Ouverture")];

/** Photo camera in hand: what the dial adjusts, the values, the dial and autofocus. */
function Camera({ r }: { r: ArcRaid }) {
  const s = r.stats;
  const { toast } = useNav();
  const press = (action: string) => () => raidAction(action, "press").catch((err: Error) => toast(err.message, "error"));
  const focus = s.cameraFocus === undefined ? "–" : s.cameraFocus >= 65535 ? "∞" : s.cameraFocus >= 100 ? `${(s.cameraFocus / 100).toLocaleString(locale(), { maximumFractionDigits: 1 })} m` : `${s.cameraFocus} cm`;
  const values = [s.cameraFocal ? `${s.cameraFocal} mm` : "–", focus, s.cameraAperture ? `f/${(s.cameraAperture / 10).toLocaleString(locale(), { maximumFractionDigits: 1 })}` : "–"];
  const lens = (s.cameraLens ?? 0) - 1; // 0 focal, 1 focus, 2 aperture, −1 none
  return (
    <section class="raid-card raid-camera">
      <div class="raid-camera-modes">
        {LENS().map((label, i) => (
          <div key={i} class={`raid-camera-mode${lens === i ? " on" : ""}`}>
            <small>{label}</small>
            <strong>{values[i]}</strong>
          </div>
        ))}
      </div>
      <div class="raid-camera-row">
        <button class="raid-key" onClick={press("camera-prev")}>
          <strong>‹ {tr("Setting", "Réglage")}</strong>
        </button>
        <DialKey delta={-1} label={tr("Less", "Moins")} />
        <DialKey delta={1} label={tr("More", "Plus")} />
        <button class="raid-key" onClick={press("camera-next")}>
          <strong>{tr("Setting", "Réglage")} ›</strong>
        </button>
        <button class={`raid-key${s.cameraAutoFocus === 1 ? " on" : ""}`} aria-pressed={s.cameraAutoFocus === 1} onClick={press("camera-autofocus")}>
          <strong>{tr("Autofocus", "Autofocus")}</strong>
          <small>{s.cameraAutoFocus === 1 ? tr("on", "activé") : tr("off", "désactivé")}</small>
        </button>
      </div>
    </section>
  );
}

export function RaidView({ header, hidden }: { header: ComponentChildren; hidden: RaidKey[] }) {
  const r = useRaid();
  const { toast } = useNav();
  if (!r || !(inRaid(r) || inCamera(r))) return <Waiting r={r} header={header} />;

  const s = r.stats;
  const press = (action: string) => () => raidAction(action, "press").catch((err: Error) => toast(err.message, "error"));
  const load = s.encumbrance;
  const emotes = r.emotes.length ? r.emotes : [];
  const ammo = ammoLevel(r);
  const show = (k: RaidKey) => !hidden.includes(k);

  const keys = [
    show("flashlight") && <Key key="fl" icon={<FlashlightIcon on={s.flashlight === 1} />} label={tr("Flashlight", "Lampe")} on={s.flashlight === 1} onPress={press("flashlight")} />,
    show("map") && <Key key="map" icon={<MapIcon />} label={tr("Map", "Carte")} onPress={press("map")} />,
    show("inventory") && <Key key="inv" icon={<BackpackIcon />} label={tr("Inventory", "Inventaire")} onPress={press("inventory")} />,
    show("party-talk") && <TalkKey key="party" action="party-talk" icon={<PartyIcon />} label={tr("Party", "Groupe")} cls={voiceClass(s.partyVoice, s.partyOpen)} />,
    show("proximity-talk") && <TalkKey key="prox" action="proximity-talk" icon={<ProximityIcon />} label={tr("Proximity", "Proximité")} cls={voiceClass(s.proximityVoice, s.proximityOpen)} />,
    show("hud") && <Key key="hud" icon={<HudIcon />} label="HUD" sub={HUD()[s.hud ?? 0]} onPress={press("hud")} />,
    show("ping-audience") && <Key key="ping" icon={<PingIcon />} label={tr("Pings", "Pings")} sub={s.pingAudience === 1 ? tr("Everybody", "Tout le monde") : tr("Squad", "Escouade")} onPress={press("ping-audience")} />,
    show("emote-loudness") && <Key key="loud" icon={<LoudnessIcon />} label={tr("Emotes", "Emotes")} sub={LOUD()[s.emoteLoudness ?? 0]} onPress={press("emote-loudness")} />,
  ].filter(Boolean);
  const camera = inCamera(r);
  const withKeys = camera || keys.length > 0;
  const withEmotes = show("emotes") && !camera;

  return (
    <div class={`raid${isDown(r) ? " is-down" : ""}${(s.flashBlindness ?? 0) > 0 ? " blinded" : ""}`}>
      {header}
      <div class={`raid-grid${withKeys ? "" : " no-keys"}${withEmotes ? "" : " no-emotes"}`}>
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

        <section class={`raid-card raid-mid ammo-${ammo}`}>
          <div class="raid-ammo">
            <span>{ammo === "empty" ? tr("Reload!", "Recharge !") : ammo === "low" ? tr("Low ammo", "Munitions basses") : tr("Ammo", "Munitions")}</span>
            <strong>{s.ammo ?? "–"}</strong>
            <small>/ {s.ammoReserve ?? "–"}</small>
          </div>
        </section>

        {camera ? (
          <Camera r={r} />
        ) : (
          keys.length > 0 && (
            <section class="raid-card raid-keys" style={{ "--cols": keys.length > 6 ? 4 : Math.ceil(keys.length / 2) }}>
              {keys}
            </section>
          )
        )}

        {withEmotes && (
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
        )}
      </div>
    </div>
  );
}

/** Raid page settings: show the Edge when a match starts, the keys shown. */
export function RaidSettings({ options }: { options: RaidOptions }) {
  const { toast } = useNav();
  const save = (o: Partial<RaidOptions>) => arcRequest("raid-options", o).catch((err: Error) => toast(err.message, "error"));
  return (
    <div class="arc-settings">
      <section>
        <h2>{tr("When a match starts", "Au début d'un match")}</h2>
        <p>{tr("Whatever Edge is on screen, the Xeneon shows this one with your raid.", "Quel que soit l'Edge affiché, le Xeneon passe sur celui-ci avec ton raid.")}</p>
        <div class="arc-chips">
          <button class={`arc-chip${options.autoOpen ? " on" : ""}`} aria-pressed={options.autoOpen} onClick={() => save({ autoOpen: !options.autoOpen })}>
            {tr("Show the raid by itself", "Afficher le raid tout seul")}
          </button>
        </div>
      </section>
      <section>
        <h2>{tr("Keys shown", "Touches affichées")}</h2>
        <p>{tr("Hide what you don't use: the other keys get bigger.", "Masque ce qui ne te sert pas : les autres touches s'agrandissent.")}</p>
        <div class="arc-chips">
          {RAID_KEYS.map((k) => {
            const on = !options.hidden.includes(k);
            return (
              <button key={k} class={`arc-chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => save({ hidden: on ? [...options.hidden, k] : options.hidden.filter((h) => h !== k) })}>
                {KEY_NAMES[k]()}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}