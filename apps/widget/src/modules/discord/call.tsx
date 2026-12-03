import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { DiscordState, DiscordVoiceUser } from "@raidtech/protocol";
import { useCompact, useNow } from "../../hooks.ts";
import { CameraIcon, CompactIcon, HangUpIcon, HeadphonesIcon, LiveIcon, MicIcon, ScreenIcon, SlidersIcon, SoundboardIcon } from "../../icons.tsx";
import { tr } from "../../i18n.ts";
import { useNav } from "../../shell/nav.ts";
import { Slider } from "../../shell/Slider.tsx";
import { useHold } from "./extras.tsx";
import { Avatar, useDiscordCall } from "./parts.tsx";

const ignore = () => {};

export function duration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

export function CallTimer({ since }: { since: number }) {
  const now = useNow(1000);
  return <span class="dc-timer">{duration(now.getTime() - since)}</span>;
}

/** Height taken by the name and volume under each avatar (gap + name + volume line). */
const LABEL = 56;
/** Each person is a bit wider than the avatar (room for the name). */
const EXTRA_W = 28;
const GAP = 20;
const MIN_D = 36;
/** Room kept around each picture for the speaking ring and waves (× diameter, each side); keep in sync with discord.css. */
const HALO = 0.12;

/** Largest avatar diameter so that `n` people fit in the box without scrolling. */
export function fitAvatars(n: number, width: number, height: number): number {
  let best = 0;
  for (let cols = 1; cols <= Math.max(1, n); cols++) {
    const rows = Math.ceil(n / cols);
    const k = 1 + 2 * HALO;
    const d = Math.min(((width - GAP * (cols - 1)) / cols - EXTRA_W) / k, ((height - GAP * (rows - 1)) / rows - LABEL) / k);
    best = Math.max(best, d);
  }
  // Below MIN_D a face is unreadable: only then may the list scroll. -1: rounding margin.
  return Math.floor(Math.max(MIN_D, Math.min(best - 1, 200)));
}

/** Size of the box in its own CSS pixels (the module may be zoomed: never use screen pixels). */
function useBoxSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/** The tapped person, in the call view's own CSS pixels. */
type Anchor = { left: number; top: number; right: number; bottom: number };
const POP_GAP = 12;
const POP_MARGIN = 8;

/**
 * Where the popover goes: under or over the person when it fits, else beside them on the
 * roomier side; always clamped inside the view (w/h: popover size, W/H: view size).
 */
export function placePopover(a: Anchor, w: number, h: number, W: number, H: number) {
  const clamp = (v: number, max: number) => Math.max(POP_MARGIN, Math.min(v, max - POP_MARGIN));
  const cx = (a.left + a.right) / 2;
  let left: number;
  let top: number;
  if (H - a.bottom - POP_GAP >= h) {
    left = cx - w / 2;
    top = a.bottom + POP_GAP;
  } else if (a.top - POP_GAP >= h) {
    left = cx - w / 2;
    top = a.top - POP_GAP - h;
  } else {
    // Not enough height (wide, short Edge): beside the person.
    left = W - a.right >= a.left ? a.right + POP_GAP : a.left - POP_GAP - w;
    top = (a.top + a.bottom) / 2 - h / 2;
  }
  return { left: clamp(left, W - w), top: clamp(top, H - h) };
}

/** Tap a person: a small panel next to them, like Flow/Sidekick (not a full-screen sheet). */
function UserPopover(props: { user: DiscordVoiceUser; channelId: string; anchor: Anchor; onClose(): void }) {
  const { user } = props;
  const call = useDiscordCall();
  const { toast } = useNav();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  // Measure the real panel (its height changes with the stream button), then place it.
  useLayoutEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const next = placePopover(props.anchor, el.offsetWidth, el.offsetHeight, host.clientWidth, host.clientHeight);
    if (!pos || pos.left !== next.left || pos.top !== next.top) setPos(next);
  });
  return (
    <>
      <div class="dc-pop-scrim" onClick={props.onClose} />
      <div
        ref={ref}
        class="dc-pop"
        style={pos ? { left: `${pos.left}px`, top: `${pos.top}px` } : { left: 0, top: 0, visibility: "hidden" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="dc-pop-head">
          <Avatar src={user.avatar} name={user.name} />
          <span>
            <strong>{user.name}</strong>
            <small>
              {user.streaming ? tr("Live · ", "En direct · ") : ""}
              {user.deaf
                ? tr("Deafened", "Son coupé")
                : user.mute
                  ? tr("Muted", "Micro coupé")
                  : user.speaking
                    ? tr("Speaking…", "Parle…")
                    : tr("In the channel", "Dans le salon")}
            </small>
          </span>
        </div>
        {user.streaming && (
          <button
            class="dc-watch"
            onClick={() =>
              call("open-in-discord", { channelId: props.channelId }, 10_000).then(() => {
                toast(tr("Discord is open on the channel: click the stream to watch it", "Discord est ouvert sur le salon : clique sur le stream pour le regarder"));
                props.onClose();
              }, ignore)
            }
          >
            <LiveIcon />
            {tr("Watch the stream on the PC", "Regarder le stream sur le PC")}
          </button>
        )}
        <Slider
          variant="bar"
          label="Volume"
          value={user.volume}
          min={0}
          max={200}
          snap={[100]}
          marks={[100]}
          format={(v) => `${v} %`}
          onChange={(v) => call("user", { userId: user.id, volume: v }).catch(ignore)}
        />
        <div class="dc-pop-actions">
          <button class={user.localMute ? "on" : ""} onClick={() => call("user", { userId: user.id, localMute: !user.localMute }).catch(ignore)}>
            <MicIcon off={!user.localMute} />
            {user.localMute ? tr("Unmute", "Réactiver") : tr("Mute for me", "Couper pour moi")}
          </button>
          <button onClick={() => call("user", { userId: user.id, volume: 100 }).catch(ignore)} disabled={user.volume === 100}>
            {tr("Reset to 100 %", "Remettre à 100 %")}
          </button>
        </div>
      </div>
    </>
  );
}

/** The people in the call: big round avatars, green ring when they speak. */
export function CallView({ state, onSelf }: { state: DiscordState; onSelf(): void }) {
  const ch = state.channel!;
  const [box, size] = useBoxSize();
  const d = fitAvatars(ch.users.length, size.w, size.h);
  const [open, setOpen] = useState<{ id: string; anchor: Anchor } | null>(null);
  const openUser = open ? ch.users.find((u) => u.id === open.id) : undefined;

  const onTap = (u: DiscordVoiceUser, e: MouseEvent) => {
    if (u.self) return onSelf();
    const el = box.current!;
    const host = el.getBoundingClientRect();
    // Rects are in screen pixels; the module may be zoomed: convert to the view's CSS pixels.
    const k = host.width / (el.offsetWidth || host.width || 1) || 1;
    // Anchor on the picture, not the whole button (the name under it is not where the eye is).
    const target = (e.currentTarget as HTMLElement).querySelector(".dc-person-pic") ?? (e.currentTarget as HTMLElement);
    const r = target.getBoundingClientRect();
    setOpen({
      id: u.id,
      anchor: { left: (r.left - host.left) / k, top: (r.top - host.top) / k, right: (r.right - host.left) / k, bottom: (r.bottom - host.top) / k },
    });
  };

  return (
    <div class="dc-callview" ref={box}>
      <div class={`dc-people${d <= MIN_D ? " crowded" : ""}`} style={{ "--d": `${d}px` }}>
        {ch.users.map((u) => (
          <button
            key={u.id}
            class={`dc-person${u.speaking && !u.mute && !u.deaf ? " speaking" : ""}${u.deaf ? " deaf" : u.mute ? " mute" : ""}${u.localMute ? " local-mute" : ""}${u.streaming ? " streaming" : ""}`}
            onClick={(e) => onTap(u, e as unknown as MouseEvent)}
          >
            <span class="dc-person-pic">
              <Avatar src={u.avatar} name={u.name} />
              {(u.streaming || u.video) && <span class="dc-person-live">{u.streaming ? tr("LIVE", "EN DIRECT") : tr("CAMERA", "CAMÉRA")}</span>}
              {(u.mute || u.deaf) && <span class="dc-person-flag">{u.deaf ? <HeadphonesIcon off /> : <MicIcon off />}</span>}
              {u.localMute && !u.mute && !u.deaf && (
                <span class="dc-person-flag local">
                  <HeadphonesIcon off />
                </span>
              )}
            </span>
            <span class="dc-person-name">
              {u.name}
              {u.self && <em> {tr("(you)", "(toi)")}</em>}
            </span>
            {!u.self && u.volume !== 100 && <span class="dc-person-vol">{u.volume} %</span>}
          </button>
        ))}
      </div>
      {open && openUser && <UserPopover user={openUser} channelId={ch.id} anchor={open.anchor} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** One big square key of the control column. */
function Key(props: {
  label: string;
  tone?: "danger" | "on" | "leave";
  holding?: boolean;
  onClick?(): void;
  handlers?: Record<string, unknown>;
  children: preact.ComponentChildren;
  pressed?: boolean;
}) {
  return (
    <button
      class={`dc-key${props.tone ? ` ${props.tone}` : ""}${props.holding ? " holding" : ""}`}
      aria-pressed={props.pressed}
      aria-label={props.label}
      onClick={props.onClick}
      {...props.handlers}
    >
      {props.children}
      <span>{props.label}</span>
    </button>
  );
}

/**
 * Always-visible column of big keys (Flow / Sidekick style): mic (hold = talk), headset,
 * camera, screen share, soundboard, hang up (hold), settings.
 */
export function ControlColumn(props: { state: DiscordState; onSettings(): void; onSounds(): void }) {
  const { state } = props;
  const call = useDiscordCall();
  const { toast } = useNav();
  const inCall = !!state.channel;
  const [compact, setCompact] = useCompact();

  const before = useRef(false);
  const mute = useHold({
    onTap: () => call("mute").catch(ignore),
    onHoldStart: () => {
      before.current = state.mute;
      call("mute", { value: !before.current }).catch(ignore);
    },
    onHoldEnd: () => call("mute", { value: before.current }).catch(ignore),
  });
  const leave = useHold({
    ms: 700,
    onTap: () => toast(tr("Hold “Leave” to hang up", "Maintiens « Quitter » pour raccrocher")),
    onHoldStart: () => call("leave").catch(ignore),
  });

  return (
    <nav class={`dc-keys${inCall ? " in-call" : ""}`}>
      <Key label={state.mute ? tr("Muted", "Micro coupé") : tr("Mic", "Micro")} tone={state.mute ? "danger" : undefined} holding={mute.holding} handlers={mute.handlers} pressed={state.mute}>
        <MicIcon off={state.mute} />
      </Key>
      <Key label={state.deaf ? tr("Deafened", "Son coupé") : tr("Headset", "Casque")} tone={state.deaf ? "danger" : undefined} onClick={() => call("deafen").catch(ignore)} pressed={state.deaf}>
        <HeadphonesIcon off={state.deaf} />
      </Key>
      {inCall && (
        <>
          <Key label={tr("Camera", "Caméra")} tone={state.video ? "on" : undefined} onClick={() => call("video", undefined, 15_000).catch(ignore)} pressed={state.video}>
            <CameraIcon off={!state.video} />
          </Key>
          <Key
            label={state.screenshare ? tr("Stop", "Arrêter") : tr("Share", "Partager")}
            tone={state.screenshare ? "on" : undefined}
            onClick={() =>
              call("screenshare", undefined, 15_000).then(
                () => !state.screenshare && toast(tr("Pick the window to share on the PC", "Choisis la fenêtre à partager sur le PC")),
                ignore,
              )
            }
            pressed={state.screenshare}
          >
            <ScreenIcon />
          </Key>
          <Key label={tr("Sounds", "Sons")} onClick={props.onSounds}>
            <SoundboardIcon />
          </Key>
          <Key label={tr("Leave", "Quitter")} tone="leave" holding={leave.holding} handlers={leave.handlers}>
            <HangUpIcon />
          </Key>
        </>
      )}
      <span class="dc-keys-spacer" />
      <div class="dc-keys-foot">
        <button class="dc-key small" onClick={props.onSettings} aria-label={tr("Settings", "Réglages")}>
          <SlidersIcon />
          <span>{state.mode === "ptt" ? tr("Settings · PTT", "Réglages · PTT") : tr("Settings", "Réglages")}</span>
        </button>
        <button
          class="dc-key small square"
          onClick={() => setCompact(!compact)}
          aria-pressed={compact}
          aria-label={compact ? tr("Show labels", "Afficher les textes") : tr("Icons only", "Icônes seules")}
        >
          <CompactIcon collapsed={compact} />
        </button>
      </div>
    </nav>
  );
}
