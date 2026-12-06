// The raid page, drawn after the game's HUD and menus: vitals like the HUD's bottom left, the weapon card like its
// bottom right, the keys and emotes as inventory slots. Data from the game's Stream Deck pipe (hub: gamelink.ts).
import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { locale, tr } from "../../apps/widget/src/i18n.ts";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { BackpackIcon, FlashlightIcon, HudIcon, LoudnessIcon, MapIcon, PartyIcon, PingIcon, ProximityIcon } from "./raidIcons.tsx";
import { useNow } from "../../apps/widget/src/hooks.ts";
import { ammoLevel, arcRequest, inCamera, inRaid, isDown, isLatched, raidAction, raidDial, raidEmote, raidSince, setLatched, useRaid } from "./store.ts";
import { ARC_ID, PLAYER, RAID_KEYS, VOICE, type ArcRaid, type RaidKey, type RaidOptions } from "./types.ts";
import { ArcBackdrop } from "./RadarBackdrop.tsx";
import { HUB_HTTP } from "../../apps/widget/src/hub.ts";
import { EMOTE_COLS, EMOTE_ROWS, EMOTE_TILE, emoteIcon, emoteNames } from "./emotes.ts";
import { Section, SettingsPage, Tag, Toggle, pad3 } from "./ui.tsx";

/** "CantHearYou_00" → the game's own name ("Can't Hear You" / "J'entends rien"), else "Cant Hear You" (spaced). */
export function emoteName(raw: string) {
  const known = emoteNames(raw);
  if (known) return tr(known[0], known[1]);
  return raw.replace(/_\d+$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
}

const EMOTE_SHEET = `${HUB_HTTP}/m/${ARC_ID}/emotes.png`;

/** One tile of emotes.png, as an SVG box of `size` centred on (x, y). */
function EmoteIcon({ tile, x, y, size }: { tile: number; x: number; y: number; size: number }) {
  const tx = (tile % EMOTE_COLS) * EMOTE_TILE;
  const ty = Math.floor(tile / EMOTE_COLS) * EMOTE_TILE;
  return (
    <svg class="ar-wedge-icon" x={x - size / 2} y={y - size / 2} width={size} height={size} viewBox={`${tx} ${ty} ${EMOTE_TILE} ${EMOTE_TILE}`}>
      <image href={EMOTE_SHEET} width={EMOTE_COLS * EMOTE_TILE} height={EMOTE_ROWS * EMOTE_TILE} />
    </svg>
  );
}

const ignore = () => {};

/**
 * A HUD bar: label and value above a framed track. What was just lost stays a moment behind the fill (red for
 * health, pink for the shield) before it drains, like in the game: the trail follows the value with a delay.
 */
function Bar({ label, value, max = 100, kind, text }: { label: string; value?: number; max?: number; kind: string; text?: string }) {
  const pct = Math.max(0, Math.min(100, ((value ?? 0) / max) * 100));
  return (
    <div class={`ar-bar ${kind}${value === undefined ? " unknown" : ""}`}>
      <span class="ar-bar-label">{label}</span>
      <strong class="ar-bar-value">{value === undefined ? "–" : (text ?? value)}</strong>
      <span class="ar-bar-track">
        <span class="ar-bar-in" style={{ "--pct": `${pct}%` }}>
          <span class="ar-bar-trail" />
          <span class="ar-bar-fill" />
        </span>
      </span>
    </div>
  );
}

const HeartIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 20.5 4.2 12.9A4.9 4.9 0 0 1 12 6.6a4.9 4.9 0 0 1 7.8 6.3Z" fill="currentColor" />
    <path d="M5.5 12.5h3.2l1.5-2.6 2.4 4.6 1.6-2h4.3" fill="none" stroke="#121726" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" />
  </svg>
);

/** The HUD's bottom left: a cyan marker and a name, the shield in four segments over the health. */
function Vitals({ r }: { r: ArcRaid }) {
  const s = r.stats;
  const st = s.playerStatus;
  const down = isDown(r);
  const out = st === PLAYER.dead || st === PLAYER.defeated;
  const load = s.encumbrance;
  const since = raidSince();
  const now = useNow(30_000).getTime();
  return (
    <section class={`ar-panel ar-vitals${down ? " down" : ""}${out ? " out" : ""}`}>
      <div class="ar-id" role={down ? "alert" : undefined}>
        <span class="ar-avatar">
          {/* Default avatar of our own: dark disc, thin ring, a white R. */}
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="11.2" fill="#0c0f18" stroke="rgb(255 255 255 / 0.35)" stroke-width="0.6" />
            <path d="M9 17.6V6.6h3.9a3.2 3.2 0 0 1 0 6.4H9M12.4 13l3.6 4.6" fill="none" stroke="#fff" stroke-width="2.4" stroke-linejoin="round" />
          </svg>
        </span>
        <span class="ar-id-text">
          <strong>{tr("Raider", "Raider")}</strong>
          <small class={`ar-id-status${down ? " down" : out ? " out" : ""}`}>
            {down
              ? tr("Downed", "À terre")
              : out
                ? st === PLAYER.dead
                  ? tr("Dead", "Mort")
                  : tr("Out of the match", "Éliminé")
                : since
                  ? tr(`Raid in progress (${Math.max(1, Math.round((now - since) / 60_000))} min)`, `Raid en cours (${Math.max(1, Math.round((now - since) / 60_000))} min)`)
                  : tr("Raid in progress", "Raid en cours")}
          </small>
        </span>
        {down && (
          <span class="ar-heart">
            <HeartIcon />
          </span>
        )}
      </div>
      <Bar label={tr("Shield", "Bouclier")} value={s.shield} kind="shield" />
      <Bar label={down ? tr("Bleeding out", "Hémorragie") : tr("Health", "Santé")} value={s.health} kind={down ? "health bleed" : "health"} />
      <div class="ar-vitals-more">
        <Bar label={tr("Stamina", "Endurance")} value={s.stamina} kind="stamina" />
        <Bar
          label={tr("Carry load", "Poids porté")}
          value={load === undefined ? undefined : Math.min(load, 255)}
          kind={`load${(load ?? 0) > 100 ? " over" : ""}`}
          text={load === undefined ? undefined : `${load >= 255 ? "255+" : load}%`}
        />
      </div>
    </section>
  );
}

/** Splits a label over two lines at the space nearest its middle. */
function twoLines(text: string): string[] {
  if (text.length < 10 || !text.includes(" ")) return [text];
  const mid = text.length / 2;
  let best = -1;
  for (let i = 0; i < text.length; i++) if (text[i] === " " && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
  return [text.slice(0, best), text.slice(best + 1)];
}

/** Point at `deg` (0 = top, clockwise) and radius `r` on the 200×200 wheel. */
const xy = (deg: number, r: number): [number, number] => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [100 + r * Math.cos(a), 100 + r * Math.sin(a)];
};
const at = (deg: number, r: number) => xy(deg, r).map((n) => n.toFixed(2)).join(" ");

/** The game's emote wheel: a dark disc, a thin inner ring, eight slices around (one tap each). */
function Wheel({ emotes, onPick }: { emotes: (string | null)[]; onPick(i: number): void }) {
  const R = 98;
  const IN = 52;
  return (
    <section class="ar-wheel" aria-label={tr("Emotes", "Emotes")}>
      <svg viewBox="0 0 200 200">
        <circle class="ar-wheel-disc" cx="100" cy="100" r={R} />
        {Array.from({ length: 8 }, (_, i) => {
          const e = emotes[i];
          const a0 = i * 45 - 22.5;
          const a1 = a0 + 45;
          const d = `M${at(a0, IN)} L${at(a0, R)} A${R} ${R} 0 0 1 ${at(a1, R)} L${at(a1, IN)} A${IN} ${IN} 0 0 0 ${at(a0, IN)}Z`;
          const name = e ? emoteName(e).toUpperCase() : tr("Empty", "Vide").toUpperCase();
          const tile = e ? emoteIcon(e) : undefined;
          const [x, y] = xy(i * 45, 75);
          if (tile !== undefined)
            // The game's icon, its name in small type under it (squeezed when it would spill on the next slice).
            return (
              <g key={i} class="ar-wedge" role="button" aria-label={name} onClick={() => onPick(i)}>
                <path d={d} />
                <EmoteIcon tile={tile} x={x} y={y - 4} size={30} />
                <text class="ar-wedge-name" x={x} y={y + 14} {...(name.length > 13 ? { textLength: 40, lengthAdjust: "spacingAndGlyphs" } : {})}>
                  {name}
                </text>
              </g>
            );
          const lines = twoLines(name);
          return (
            <g key={i} class={`ar-wedge${e ? "" : " empty"}`} role="button" aria-disabled={!e} onClick={() => e && onPick(i)}>
              <path d={d} />
              <text x={x} y={y - (lines.length - 1) * 4.2}>
                {lines.map((l, j) => (
                  <tspan key={j} x={x} dy={j ? 8.4 : 0}>
                    {l}
                  </tspan>
                ))}
              </text>
            </g>
          );
        })}
        <circle class="ar-wheel-ring" cx="100" cy="100" r={IN} />
        <text class="ar-wheel-center" x="100" y="100">
          {tr("EMOTES", "EMOTES")}
        </text>
      </svg>
    </section>
  );
}

function voiceClass(state?: number, open?: number) {
  if (state === VOICE.talking) return " talking";
  if (open === 1) return " open";
  if (state === VOICE.muted || state === VOICE.blocked || state === VOICE.inputFailure) return " off";
  return "";
}

/** An inventory slot used as a key: icon in the middle, name at the bottom, cream when on (like a selected slot). */
function Slot({ icon, label, sub, on, toggle, cls = "", onPress }: { icon: ComponentChildren; label: string; sub?: string; on?: boolean; toggle?: boolean; cls?: string; onPress(): void }) {
  return (
    <button class={`ar-slot${on ? " on" : ""}${toggle ? " toggle" : ""}${cls}`} onClick={onPress} aria-pressed={on}>
      <span class="ar-slot-icon">{icon}</span>
      <span class="ar-slot-foot">
        <strong>{label}</strong>
        {sub && <small>{sub}</small>}
      </span>
    </button>
  );
}

/** Under this, a touch is a tap: the channel stays open until the next tap. Longer: push to talk. */
const TAP_MS = 350;

/** Voice key: tap to open or close the channel, hold to talk while held. */
function TalkSlot({ action, icon, label, cls }: { action: string; icon: ComponentChildren; label: string; cls: string }) {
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
      class={`ar-slot talk toggle${latched ? " latched" : ""}${cls}`}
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
      <span class="ar-slot-icon">{icon}</span>
      <span class="ar-slot-foot">
        <strong>{label}</strong>
        <small>{latched ? tr("Open", "Ouvert") : tr("Hold to talk", "Maintenir pour parler")}</small>
      </span>
    </button>
  );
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

/** The game's confirmation box: cream card, heavy title, a line of text. */
function Notice({ title, text }: { title: string; text: string }) {
  return (
    <div class="ar-center">
      <div class="ar-notice">
        <div class="ar-cream">
          <h2>{title}</h2>
          <p>{text}</p>
        </div>
      </div>
    </div>
  );
}

function Waiting({ r }: { r: ArcRaid | undefined }) {
  if (!r || r.link === "closed")
    return <Notice title={tr("ARC Raiders is not running", "ARC Raiders n'est pas lancé")} text={tr("Your health, ammo and keys show up here as soon as you are in a raid.", "Ta santé, tes munitions et tes touches s'affichent ici dès que tu es en raid.")} />;
  if (r.link === "busy")
    return (
      <Notice
        title={tr("Game link busy", "Liaison occupée")}
        text={tr("The game talks to one app at a time (Embark's Stream Deck plugin, RaidMate…). Close it and this page connects by itself.", "Le jeu ne parle qu'à une application à la fois (plugin Stream Deck d'Embark, RaidMate…). Ferme-la et cette page se connecte toute seule.")}
      />
    );
  return <PlayBanner title={tr("Not in a raid", "Pas en raid")} text={tr("Deploy and this page fills in by itself.", "Lance un raid et cette page se remplit toute seule.")} />;
}

/** Waiting for a raid, after the game's big yellow PLAY button: a dark block with a chevron, a heavy title. */
function PlayBanner({ title, text }: { title: string; text: string }) {
  return (
    <div class="ar-center">
      <div class="ar-play">
        <span class="ar-play-mark">
          <svg viewBox="0 0 80 80" aria-hidden="true">
            <polygon points="12,6 34,6 68,40 34,74 12,74 46,40" />
          </svg>
        </span>
        <span class="ar-play-text">
          <strong>{title}</strong>
          <small>{text}</small>
        </span>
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
  const turn = () =>
    raidDial(delta).catch((err: Error) => {
      stop();
      toast(err.message, "error");
    });
  return (
    <button
      class="ar-slot ar-dial"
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
  const num = (n: number) => n.toLocaleString(locale(), { maximumFractionDigits: 1 });
  const focus = s.cameraFocus === undefined ? "–" : s.cameraFocus >= 65535 ? "∞" : s.cameraFocus >= 100 ? `${num(s.cameraFocus / 100)} m` : `${s.cameraFocus} cm`;
  const values = [s.cameraFocal ? `${s.cameraFocal} mm` : "–", focus, s.cameraAperture ? `f/${num(s.cameraAperture / 10)}` : "–"];
  const lens = (s.cameraLens ?? 0) - 1; // 0 focal, 1 focus, 2 aperture, −1 none
  return (
    <section class="ar-panel ar-camera">
      <h2 class="ar-h">{tr("Camera", "Appareil photo")}</h2>
      <div class="ar-camera-modes">
        {LENS().map((label, i) => (
          <div key={i} class={`ar-camera-mode${lens === i ? " on" : ""}`}>
            <small>{label}</small>
            <strong>{values[i]}</strong>
          </div>
        ))}
      </div>
      <div class="ar-camera-row">
        <button class="ar-slot ar-text" onClick={press("camera-prev")}>
          ‹ {tr("Setting", "Réglage")}
        </button>
        <DialKey delta={-1} label={tr("Less", "Moins")} />
        <DialKey delta={1} label={tr("More", "Plus")} />
        <button class="ar-slot ar-text" onClick={press("camera-next")}>
          {tr("Setting", "Réglage")} ›
        </button>
        <button class={`ar-slot ar-text${s.cameraAutoFocus === 1 ? " on" : ""}`} aria-pressed={s.cameraAutoFocus === 1} onClick={press("camera-autofocus")}>
          {tr("Autofocus", "Autofocus")}
        </button>
      </div>
    </section>
  );
}

export function RaidView({ top, hints, hidden, calm }: { top: ComponentChildren; hints: ComponentChildren; hidden: RaidKey[]; calm: string }) {
  const r = useRaid();
  const { toast } = useNav();
  if (!r || !(inRaid(r) || inCamera(r)))
    return (
      <div class={`ar${calm}`}>
        <ArcBackdrop />
        {top}
        <Waiting r={r} />
        {hints}
      </div>
    );

  const s = r.stats;
  const press = (action: string) => () => raidAction(action, "press").catch((err: Error) => toast(err.message, "error"));
  const emotes = r.emotes.length ? r.emotes : [];
  const ammo = ammoLevel(r);
  const show = (k: RaidKey) => !hidden.includes(k);

  const keys = [
    show("flashlight") && <Slot key="fl" icon={<FlashlightIcon on={s.flashlight === 1} />} label={tr("Flashlight", "Lampe")} sub={s.flashlight === 1 ? tr("On", "Allumée") : tr("Off", "Éteinte")} on={s.flashlight === 1} onPress={press("flashlight")} />,
    show("map") && <Slot key="map" icon={<MapIcon />} label={tr("Map", "Carte")} onPress={press("map")} />,
    show("inventory") && <Slot key="inv" icon={<BackpackIcon />} label={tr("Inventory", "Inventaire")} onPress={press("inventory")} />,
    show("party-talk") && <TalkSlot key="party" action="party-talk" icon={<PartyIcon />} label={tr("Party", "Groupe")} cls={voiceClass(s.partyVoice, s.partyOpen)} />,
    show("proximity-talk") && <TalkSlot key="prox" action="proximity-talk" icon={<ProximityIcon />} label={tr("Proximity", "Proximité")} cls={voiceClass(s.proximityVoice, s.proximityOpen)} />,
    show("hud") && <Slot key="hud" icon={<HudIcon />} label="HUD" sub={HUD()[s.hud ?? 0]} onPress={press("hud")} />,
    show("ping-audience") && <Slot key="ping" icon={<PingIcon />} label={tr("Pings", "Pings")} sub={s.pingAudience === 1 ? tr("Everybody", "Tout le monde") : tr("Squad", "Escouade")} onPress={press("ping-audience")} />,
    show("emote-loudness") && <Slot key="loud" icon={<LoudnessIcon />} label={tr("Emotes", "Emotes")} sub={LOUD()[s.emoteLoudness ?? 0]} onPress={press("emote-loudness")} />,
  ].filter(Boolean);
  const camera = inCamera(r);
  const withKeys = camera || keys.length > 0;
  const withEmotes = show("emotes") && !camera;

  return (
    <div class={`ar${calm}${isDown(r) ? " is-down" : ""}${(s.flashBlindness ?? 0) > 0 ? " blinded" : ""}`}>
      <ArcBackdrop />
      {top}
      <div class={`ar-raid${withKeys ? "" : " no-keys"}${withEmotes ? "" : " no-emotes"}`}>
        <Vitals r={r} />

        <section class={`ar-weapon ammo-${ammo}`}>
          <div class="ar-weapon-head">
            <Tag kind="dark">{tr("Ammo", "Munitions")}</Tag>
            {ammo === "low" && <Tag kind="orange">{tr("Low", "Basses")}</Tag>}
            {ammo === "empty" && <Tag kind="red">{tr("Reload!", "Recharge !")}</Tag>}
          </div>
          <strong key={s.ammo} class="ar-ammo">{pad3(s.ammo)}</strong>
          <span class="ar-reserve">
            <i class="ar-rounds" />
            {pad3(s.ammoReserve)}
            <small>{tr("in reserve", "en réserve")}</small>
          </span>
        </section>

        {camera ? (
          <Camera r={r} />
        ) : (
          keys.length > 0 && (
            <section class="ar-panel ar-keys" style={{ "--cols": keys.length > 6 ? 4 : Math.ceil(keys.length / 2) }}>
              <h2 class="ar-h">{tr("Quick use", "Utilisation rapide")}</h2>
              <div class="ar-slots">{keys}</div>
            </section>
          )
        )}

        {withEmotes && <Wheel emotes={emotes} onPick={(i) => raidEmote(i).catch((err: Error) => toast(err.message, "error"))} />}
      </div>
      {hints}
    </div>
  );
}

/** Both settings pages end with this: the animations, on or off (for every page of this Edge and its island). */
export function DisplaySection({ options }: { options: RaidOptions }) {
  const { toast } = useNav();
  const save = (o: Partial<RaidOptions>) => arcRequest("raid-options", o).catch((err: Error) => toast(err.message, "error"));
  const on = options.animations !== false;
  const radar = options.radar !== false;
  return (
    <Section title={tr("Display", "Affichage")}>
      <div class="ar-toggles">
        <Toggle label={tr("Animations", "Animations")} on={on} onPress={() => save({ animations: !on })} />
        <Toggle label={tr("Radar background", "Fond radar")} on={radar} onPress={() => save({ radar: !radar })} />
      </div>
    </Section>
  );
}

/** Raid page settings, in the game's settings style: sections of yellow switches. */
export function RaidSettings({ options }: { options: RaidOptions }) {
  const { toast } = useNav();
  const save = (o: Partial<RaidOptions>) => arcRequest("raid-options", o).catch((err: Error) => toast(err.message, "error"));
  return (
    <SettingsPage
      side={
        <>
        <Section title={tr("Match start", "Début de match")}>
          <Toggle label={tr("Show the raid by itself, whatever Edge is on screen", "Afficher le raid tout seul, quel que soit l'Edge affiché")} on={options.autoOpen} onPress={() => save({ autoOpen: !options.autoOpen })} />
        </Section>
        <DisplaySection options={options} />
        </>
      }
      main={
        <Section title={tr("Keys shown", "Touches affichées")}>
          <p class="ar-note">{tr("Hide what you don't use: the other keys get bigger.", "Masque ce qui ne te sert pas : les autres touches s'agrandissent.")}</p>
          <div class="ar-toggles">
            {RAID_KEYS.map((k) => {
              const on = !options.hidden.includes(k);
              return <Toggle key={k} label={KEY_NAMES[k]()} on={on} onPress={() => save({ hidden: on ? [...options.hidden, k] : options.hidden.filter((h) => h !== k) })} />;
            })}
          </div>
        </Section>
      }
    />
  );
}
