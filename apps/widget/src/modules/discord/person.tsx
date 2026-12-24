import { useEffect, useRef, useState } from "preact/hooks";
import type { DiscordVoiceUser } from "@raidtech/protocol";
import { HeadphonesIcon, MicIcon } from "../../icons.tsx";
import { tr } from "../../i18n.ts";
import { useHold } from "./extras.tsx";
import { Avatar, useDiscordCall } from "./parts.tsx";

/** Hold this long to mute; the ring around the picture fills meanwhile (keep in sync with .dc-hold in discord.css). */
const HOLD_MS = 550;
/** Longest of the mute / unmute animations. */
const FX_MS = 700;

/**
 * Whether this person is muted for us, shown at once when we ask for it: Discord's answer takes a moment, and the
 * animation must follow the finger. Falls back to what Discord says if it refuses.
 */
function useMuted(real: boolean, ask: (value: boolean) => Promise<unknown>) {
  const [wanted, setWanted] = useState<boolean>();
  const timer = useRef<number>();
  useEffect(() => {
    if (wanted === real) setWanted(undefined);
  }, [wanted, real]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const muted = wanted ?? real;
  const toggle = () => {
    const value = !muted;
    clearTimeout(timer.current);
    setWanted(value);
    ask(value).then(
      () => (timer.current = window.setTimeout(() => setWanted(undefined), 1000)),
      () => setWanted(undefined),
    );
  };
  return [muted, toggle] as const;
}

/** "mute" or "unmute" for the time of its animation, whoever changed it (held picture, panel, profile, Discord). */
function useMuteFx(muted: boolean) {
  const before = useRef(muted);
  const [fx, setFx] = useState<"mute" | "unmute">();
  useEffect(() => {
    if (before.current === muted) return;
    before.current = muted;
    setFx(muted ? "mute" : "unmute");
    const t = setTimeout(() => setFx(undefined), FX_MS);
    return () => clearTimeout(t);
  }, [muted]);
  return fx;
}

/**
 * Someone in the call. Tap: their panel (ours: the settings). Hold their picture: mute them for us, or hear them
 * again; ours: our mic.
 */
export function Person({ u, micMuted, onTap }: { u: DiscordVoiceUser; micMuted: boolean; onTap(el: HTMLElement): void }) {
  const call = useDiscordCall();
  const el = useRef<HTMLButtonElement>(null);
  const [muted, toggle] = useMuted(u.self ? micMuted : u.localMute, (value) =>
    u.self ? call("mute", { value }) : call("user", { userId: u.id, localMute: value }),
  );
  const fx = useMuteFx(muted);
  /** The hold reached its end: the ring goes, even with the finger still down. */
  const [fired, setFired] = useState(false);
  const hold = useHold({
    ms: HOLD_MS,
    slop: 24,
    tapOnClick: true,
    onTap: () => el.current && onTap(el.current),
    onHoldStart: () => {
      setFired(true);
      toggle();
    },
    onHoldEnd: () => setFired(false),
  });
  const holding = hold.holding && !fired;
  const local = !u.self && muted;
  const cut = u.mute || u.deaf;
  return (
    <button
      ref={el}
      class={[
        "dc-person",
        u.speaking && !cut && "speaking",
        u.deaf ? "deaf" : u.mute && "mute",
        local && "local-mute",
        u.streaming && "streaming",
        holding && "holding",
        fx && `fx-${fx}`,
      ]
        .filter(Boolean)
        .join(" ")}
      aria-description={u.self ? tr("Hold to mute your mic", "Maintiens pour couper ton micro") : tr("Hold to mute for you", "Maintiens pour couper pour toi")}
      onContextMenu={(e) => e.preventDefault()}
      {...hold.handlers}
    >
      <span class="dc-person-pic">
        <Avatar src={u.avatar} name={u.name} />
        <svg class={`dc-hold${muted ? " back" : ""}`} viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="47.5" />
          <circle cx="50" cy="50" r="47.5" pathLength={100} />
        </svg>
        {fx && <span key={fx} class="dc-mute-wave" />}
        {(u.streaming || u.video) && <span class="dc-person-live">{u.streaming ? tr("LIVE", "EN DIRECT") : tr("CAMERA", "CAMÉRA")}</span>}
        {cut && <span class="dc-person-flag">{u.deaf ? <HeadphonesIcon off /> : <MicIcon off />}</span>}
        {!u.self && (local || fx === "unmute") && (
          <span class={`dc-person-flag local${cut ? " left" : ""}${local ? "" : " leaving"}`}>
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
  );
}
