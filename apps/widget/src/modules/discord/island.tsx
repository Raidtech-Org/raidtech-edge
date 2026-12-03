import { HUB_HTTP } from "../../hub.ts";
import { tr } from "../../i18n.ts";
import { HangUpIcon, MicIcon, PhoneIcon } from "../../icons.tsx";
import { useNav } from "../../shell/nav.ts";
import { useHold } from "./extras.tsx";
import { useDiscordCall } from "./parts.tsx";
import { useDiscord } from "./store.ts";
import "./island.css";

const ignore = () => {};
/** Faces shown before "+N". */
const MAX_FACES = 5;

function Face({ src, name, speaking }: { src?: string; name: string; speaking?: boolean }) {
  return (
    <span class={`isl-face${speaking ? " speaking" : ""}`}>
      {src ? <img src={HUB_HTTP + src} alt="" draggable={false} /> : <span>{name.slice(0, 1).toUpperCase()}</span>}
    </span>
  );
}

/**
 * The Discord call while another module is on screen: faces only (no names), green ring on
 * whoever speaks, mic and hang up (hold). An incoming call shows the caller with Answer / Decline.
 */
export function DiscordIsland({ onOpen }: { onOpen(): void }) {
  const { state } = useDiscord();
  const call = useDiscordCall();
  const { toast } = useNav();
  const leave = useHold({
    ms: 700,
    onTap: () => toast(tr("Hold to hang up", "Maintiens pour raccrocher")),
    onHoldStart: () => call("leave").catch(ignore),
  });
  if (state?.status !== "ready") return null;

  const ring = state.ringing;
  if (ring) {
    return (
      <div key="ring" class="island ringing" role="alert" aria-label={tr(`${ring.title} is calling you`, `${ring.title} t'appelle`)}>
        <button class="isl-faces" onClick={onOpen} aria-label={tr("Open Discord", "Ouvrir Discord")}>
          <Face src={ring.icon} name={ring.title} />
          <PhoneIcon />
        </button>
        <button class="isl-btn accept" onClick={() => call("answer", { channelId: ring.channelId }, 20_000).catch(ignore)} aria-label={tr("Answer", "Répondre")}>
          <PhoneIcon />
        </button>
        <button class="isl-btn leave" onClick={() => call("ignore-call", undefined, 8000).catch(ignore)} aria-label={tr("Decline", "Refuser")}>
          <HangUpIcon />
        </button>
      </div>
    );
  }

  const ch = state.channel;
  if (!ch) return null;
  const faces = ch.users.slice(0, MAX_FACES);
  const more = ch.users.length - faces.length;
  return (
    <div key="call" class={`island${ch.users.some((u) => u.speaking && !u.mute && !u.deaf) ? " live" : ""}`}>
      <button class="isl-faces" onClick={onOpen} aria-label={tr(`${ch.users.length} in ${ch.name}: open Discord`, `${ch.users.length} dans ${ch.name} : ouvrir Discord`)}>
        {faces.map((u) => (
          <Face key={u.id} src={u.avatar} name={u.name} speaking={u.speaking && !u.mute && !u.deaf} />
        ))}
        {more > 0 && <span class="isl-more">+{more}</span>}
      </button>
      <button
        class={`isl-btn${state.mute ? " danger" : ""}`}
        onClick={() => call("mute").catch(ignore)}
        aria-pressed={state.mute}
        aria-label={state.mute ? tr("Unmute", "Réactiver le micro") : tr("Mute", "Couper le micro")}
      >
        <MicIcon off={state.mute} />
      </button>
      <button class={`isl-btn leave${leave.holding ? " holding" : ""}`} aria-label={tr("Hang up (hold)", "Raccrocher (maintenir)")} {...leave.handlers}>
        <HangUpIcon />
      </button>
    </div>
  );
}
