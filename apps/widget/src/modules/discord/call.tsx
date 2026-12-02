import { useEffect, useRef, useState } from "preact/hooks";
import type { DiscordState, DiscordVoiceUser } from "@raidtech/protocol";
import { useNow } from "../../hooks.ts";
import { CameraIcon, HangUpIcon, HeadphonesIcon, LiveIcon, MicIcon, ScreenIcon, SlidersIcon, SoundboardIcon } from "../../icons.tsx";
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

/** Height taken by the name and volume under each avatar. */
const LABEL = 46;
const GAP = 20;

/** Largest avatar diameter so that `n` people fit in the box without scrolling. */
export function fitAvatars(n: number, width: number, height: number): number {
  let best = 0;
  for (let cols = 1; cols <= Math.max(1, n); cols++) {
    const rows = Math.ceil(n / cols);
    const d = Math.min((width - GAP * (cols - 1)) / cols, (height - GAP * (rows - 1)) / rows - LABEL);
    best = Math.max(best, d);
  }
  return Math.floor(Math.max(56, Math.min(best, 180)));
}

function useBoxSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry!.contentRect;
      setSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

type Place = "below" | "above" | "left" | "right";
/** Approximate popover height (head + volume bar + actions + padding). */
const POPOVER_H = 290;

/** Tap a person: a small panel next to them, like Flow/Sidekick (not a full-screen sheet). */
function UserPopover(props: { user: DiscordVoiceUser; channelId: string; anchor: { x: number; y: number; place: Place }; onClose(): void }) {
  const { user } = props;
  const call = useDiscordCall();
  const { toast } = useNav();
  return (
    <>
      <div class="dc-pop-scrim" onClick={props.onClose} />
      <div
        class={`dc-pop ${props.anchor.place}`}
        style={{ "--x": `${props.anchor.x}px`, top: `${props.anchor.y}px` }}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="dc-pop-head">
          <Avatar src={user.avatar} name={user.name} />
          <span>
            <strong>{user.name}</strong>
            <small>
              {user.streaming ? "En direct · " : ""}
              {user.deaf ? "Son coupé" : user.mute ? "Micro coupé" : user.speaking ? "Parle…" : "Dans le salon"}
            </small>
          </span>
        </div>
        {user.streaming && (
          <button
            class="dc-watch"
            onClick={() =>
              call("open-in-discord", { channelId: props.channelId }, 10_000).then(() => {
                toast("Discord est ouvert sur le salon : clique sur le stream pour le regarder");
                props.onClose();
              }, ignore)
            }
          >
            <LiveIcon />
            Regarder le stream sur le PC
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
            {user.localMute ? "Réactiver" : "Couper pour moi"}
          </button>
          <button onClick={() => call("user", { userId: user.id, volume: 100 }).catch(ignore)} disabled={user.volume === 100}>
            Remettre à 100 %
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
  const [open, setOpen] = useState<{ id: string; x: number; y: number; place: Place } | null>(null);
  const openUser = open ? ch.users.find((u) => u.id === open.id) : undefined;

  const onTap = (u: DiscordVoiceUser, e: MouseEvent) => {
    if (u.self) return onSelf();
    const host = box.current!.getBoundingClientRect();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const h = u.streaming ? POPOVER_H + 76 : POPOVER_H;
    const spaceBelow = host.bottom - r.bottom;
    const spaceAbove = r.top - host.top;
    if (spaceBelow >= h || spaceAbove >= h) {
      const below = spaceBelow >= h;
      setOpen({ id: u.id, x: r.left - host.left + r.width / 2, y: below ? r.bottom - host.top : r.top - host.top, place: below ? "below" : "above" });
    } else {
      // Not enough height (wide, short Edge): open beside the person, on the roomier side.
      const right = host.right - r.right >= r.left - host.left;
      setOpen({ id: u.id, x: right ? r.right - host.left : r.left - host.left, y: host.height / 2, place: right ? "right" : "left" });
    }
  };

  return (
    <div class="dc-callview" ref={box}>
      <div class="dc-people" style={{ "--d": `${d}px` }}>
        {ch.users.map((u) => (
          <button
            key={u.id}
            class={`dc-person${u.speaking ? " speaking" : ""}${u.localMute ? " local-mute" : ""}${u.streaming ? " streaming" : ""}`}
            onClick={(e) => onTap(u, e as unknown as MouseEvent)}
          >
            <span class="dc-person-pic">
              <Avatar src={u.avatar} name={u.name} />
              {(u.streaming || u.video) && <span class="dc-person-live">{u.streaming ? "EN DIRECT" : "CAMÉRA"}</span>}
              {(u.mute || u.deaf) && <span class="dc-person-flag">{u.deaf ? <HeadphonesIcon off /> : <MicIcon off />}</span>}
              {u.localMute && !u.mute && !u.deaf && (
                <span class="dc-person-flag local">
                  <HeadphonesIcon off />
                </span>
              )}
            </span>
            <span class="dc-person-name">
              {u.name}
              {u.self && <em> (toi)</em>}
            </span>
            {!u.self && u.volume !== 100 && <span class="dc-person-vol">{u.volume} %</span>}
          </button>
        ))}
      </div>
      {open && openUser && <UserPopover user={openUser} channelId={ch.id} anchor={open} onClose={() => setOpen(null)} />}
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
    onTap: () => toast("Maintiens « Quitter » pour raccrocher"),
    onHoldStart: () => call("leave").catch(ignore),
  });

  return (
    <nav class={`dc-keys${inCall ? " in-call" : ""}`}>
      <Key label={state.mute ? "Micro coupé" : "Micro"} tone={state.mute ? "danger" : undefined} holding={mute.holding} handlers={mute.handlers} pressed={state.mute}>
        <MicIcon off={state.mute} />
      </Key>
      <Key label={state.deaf ? "Son coupé" : "Casque"} tone={state.deaf ? "danger" : undefined} onClick={() => call("deafen").catch(ignore)} pressed={state.deaf}>
        <HeadphonesIcon off={state.deaf} />
      </Key>
      {inCall && (
        <>
          <Key label="Caméra" tone={state.video ? "on" : undefined} onClick={() => call("video", undefined, 15_000).catch(ignore)} pressed={state.video}>
            <CameraIcon off={!state.video} />
          </Key>
          <Key
            label={state.screenshare ? "Arrêter" : "Partager"}
            tone={state.screenshare ? "on" : undefined}
            onClick={() => call("screenshare", undefined, 15_000).then(() => !state.screenshare && toast("Choisis la fenêtre à partager sur le PC"), ignore)}
            pressed={state.screenshare}
          >
            <ScreenIcon />
          </Key>
          <Key label="Sons" onClick={props.onSounds}>
            <SoundboardIcon />
          </Key>
          <Key label="Quitter" tone="leave" holding={leave.holding} handlers={leave.handlers}>
            <HangUpIcon />
          </Key>
        </>
      )}
      <span class="dc-keys-spacer" />
      <button class="dc-key small" onClick={props.onSettings} aria-label="Réglages">
        <SlidersIcon />
        <span>{state.mode === "ptt" ? "Réglages · PTT" : "Réglages"}</span>
      </button>
    </nav>
  );
}
