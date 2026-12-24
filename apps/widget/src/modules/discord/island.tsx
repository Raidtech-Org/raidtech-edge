import { cloneElement, type VNode } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { DiscordChannel, DiscordVoiceUser } from "@raidtech/protocol";
import { HUB_HTTP } from "../../hub.ts";
import { tr } from "../../i18n.ts";
import { CloseIcon, HangUpIcon, HeadphonesIcon, MicIcon, PhoneIcon } from "../../icons.tsx";
import { useNav } from "../../shell/nav.ts";
import { useHold, voiceText } from "./extras.tsx";
import { splitTitle } from "./notifs.ts";
import { useDiscordCall } from "./parts.tsx";
import { dismissPopup, isStreamer, popupMs, requestOpen, useDiscord } from "./store.ts";
import { useCalm } from "./themes.ts";
import "./island.css";

const ignore = () => {};
/** Faces shown before "+N". */
const MAX_FACES = 5;
/** How long the island stays big when someone joins or leaves. */
const EVENT_MS = 3500;
/** How long a hidden speaker keeps the first place after their last word. */
const SPEAKER_HOLD_MS = 2500;
const NO_USERS: DiscordVoiceUser[] = [];

function Face({ src, name, speaking }: { src?: string; name: string; speaking?: boolean }) {
  return (
    <span class={`isl-face${speaking ? " speaking" : ""}`}>
      {src ? <img src={HUB_HTTP + src} alt="" draggable={false} /> : <span>{name.slice(0, 1).toUpperCase()}</span>}
    </span>
  );
}

type VoiceEvent = { key: number; kind: "join" | "leave"; user: DiscordVoiceUser };

/** Someone else joined or left our voice channel (not when we switch channel). */
export function useVoiceEvent(ch: DiscordChannel | null | undefined) {
  const prev = useRef<{ id?: string; users: Map<string, DiscordVoiceUser> }>({ users: new Map() });
  const [evt, setEvt] = useState<VoiceEvent | null>(null);
  useEffect(() => {
    const p = prev.current;
    const now = new Map((ch?.users ?? []).map((u) => [u.id, u]));
    if (ch && p.id === ch.id) {
      const joined = [...now.values()].find((u) => !u.self && !p.users.has(u.id));
      const left = [...p.users.values()].find((u) => !u.self && !now.has(u.id));
      if (joined) setEvt({ key: Date.now(), kind: "join", user: joined });
      else if (left) setEvt({ key: Date.now(), kind: "leave", user: left });
    } else if (!ch) {
      setEvt(null);
    }
    prev.current = { id: ch?.id, users: now };
  }, [ch]);
  useEffect(() => {
    if (!evt) return;
    const t = setTimeout(() => setEvt(null), EVENT_MS);
    return () => clearTimeout(t);
  }, [evt]);
  return evt;
}

export const isSpeaking = (u: DiscordVoiceUser) => u.speaking && !u.mute && !u.deaf;

/**
 * The faces the island shows. Someone speaking who would be hidden behind "+N" takes the first
 * place, and keeps it a moment after their last word so short pauses don't shuffle the faces.
 */
function useShownFaces(users: DiscordVoiceUser[]) {
  // id → when they started speaking (live) or stopped (held), seen at render time.
  const pinned = useRef(new Map<string, { at: number; live: boolean }>());
  const [, tick] = useState(0);
  const now = Date.now();
  const map = pinned.current;
  for (const u of users.slice(MAX_FACES)) {
    const p = map.get(u.id);
    if (isSpeaking(u)) {
      if (!p?.live) map.set(u.id, { at: now, live: true });
    } else if (p?.live) {
      map.set(u.id, { at: now, live: false });
    }
  }
  for (const [id, p] of map) {
    const gone = !users.slice(MAX_FACES).some((u) => u.id === id);
    if (gone || (!p.live && now - p.at > SPEAKER_HOLD_MS)) map.delete(id);
  }
  const held = [...map.values()].some((p) => !p.live);
  useEffect(() => {
    if (!held) return;
    const t = setTimeout(() => tick((n) => n + 1), SPEAKER_HOLD_MS + 50);
    return () => clearTimeout(t);
  });
  // Speaking now first (latest to start first), then those just paused, then everyone else in order.
  const rank = (p: { at: number; live: boolean }) => (p.live ? 2e13 : 0) + p.at;
  const first = [...map.entries()].sort((a, b) => rank(b[1]) - rank(a[1])).map(([id]) => users.find((u) => u.id === id)!);
  const rest = users.filter((u) => !first.includes(u));
  return [...first, ...rest].slice(0, MAX_FACES);
}

/**
 * Discord while another module is on screen. By priority: an incoming call (Answer / Decline),
 * a DM or mention for a few seconds (tap: read it in Discord), someone joining / leaving the call
 * (the island grows for a moment), else the call itself: faces only (no names), green ring on
 * whoever speaks (a hidden speaker moves to the front), mic (headset when deafened, to undeafen)
 * and hang up (hold).
 */
function useIslandView(onOpen: () => void): VNode | null {
  const { state, popups } = useDiscord();
  const call = useDiscordCall();
  const { toast } = useNav();
  const leave = useHold({
    ms: 700,
    onTap: () => toast(tr("Hold to hang up", "Maintiens pour raccrocher")),
    onHoldStart: () => call("leave").catch(ignore),
  });
  const evt = useVoiceEvent(state?.status === "ready" ? state.channel : null);
  const faces = useShownFaces(state?.status === "ready" ? (state.channel?.users ?? NO_USERS) : NO_USERS);
  if (state?.status !== "ready") return null;

  const ring = state.ringing;
  if (ring) {
    return (
      <div key="ring" class="island ringing" role="alert" aria-label={tr(`${ring.title} is calling you`, `${ring.title} t'appelle`)}>
        <span class="isl-glow" aria-hidden="true" />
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

  const msg = popups[popups.length - 1];
  if (msg) {
    const { author, place } = splitTitle(msg.title);
    return (
      <div key={`msg-${msg.id}`} class={`island wide message${isStreamer() ? " streamer" : ""}`} role="status">
        <button
          class="isl-msg"
          onClick={() => {
            requestOpen(msg);
            onOpen();
          }}
        >
          <Face src={msg.icon} name={msg.title} />
          <span class="isl-msg-text">
            <strong>
              {author}
              {place && <em> · {place}</em>}
              {popups.length > 1 && <span class="isl-count">{popups.length}</span>}
            </strong>
            <small>{(msg.voice ? voiceText(msg) : msg.body) || (msg.kind === "mention" ? tr("mentioned you", "t'a mentionné") : tr("New message", "Nouveau message"))}</small>
          </span>
        </button>
        {msg.voice && (
          <button
            class="isl-btn accept"
            onClick={() => {
              popups.forEach((p) => dismissPopup(p.id));
              call("join", { channelId: msg.channelId }, 20_000).catch(ignore);
            }}
            aria-label={tr("Join", "Rejoindre")}
          >
            <HeadphonesIcon />
          </button>
        )}
        <button class="isl-btn" onClick={() => popups.forEach((p) => dismissPopup(p.id))} aria-label={tr("Close", "Fermer")}>
          <CloseIcon />
        </button>
        <span class="isl-progress" style={{ animationDuration: `${popupMs(msg)}ms` }} aria-hidden="true" />
      </div>
    );
  }

  const ch = state.channel;
  if (!ch) return null;

  if (evt) {
    return (
      <button key={`evt-${evt.key}`} class={`island wide event ${evt.kind}${isStreamer() ? " streamer" : ""}`} onClick={onOpen} role="status">
        <span class="isl-faces">
          <Face src={evt.user.avatar} name={evt.user.name} />
          <span class="isl-burst" aria-hidden="true" />
        </span>
        <span class="isl-evt-text">
          <strong>{evt.user.name}</strong>
          <small>{evt.kind === "join" ? tr("joined the call", "a rejoint l'appel") : tr("left the call", "a quitté l'appel")}</small>
        </span>
      </button>
    );
  }

  const more = ch.users.length - faces.length;
  return (
    <div key="call" class={`island${ch.users.some(isSpeaking) ? " live" : ""}`}>
      <button class="isl-faces" onClick={onOpen} aria-label={tr(`${ch.users.length} in ${ch.name}: open Discord`, `${ch.users.length} dans ${ch.name} : ouvrir Discord`)}>
        {faces.map((u) => (
          <Face key={u.id} src={u.avatar} name={u.name} speaking={isSpeaking(u)} />
        ))}
        {more > 0 && <span class="isl-more">+{more}</span>}
      </button>
      {state.deaf ? (
        // Deafened: the button undeafens, so we can get our sound (and mic) back from the island.
        <button class="isl-btn danger" onClick={() => call("deafen").catch(ignore)} aria-pressed={true} aria-label={tr("Undeafen", "Réactiver le son")}>
          <HeadphonesIcon off />
        </button>
      ) : (
        <button
          class={`isl-btn${state.mute ? " danger" : ""}`}
          onClick={() => call("mute").catch(ignore)}
          aria-pressed={state.mute}
          aria-label={state.mute ? tr("Unmute", "Réactiver le micro") : tr("Mute", "Couper le micro")}
        >
          <MicIcon off={state.mute} />
        </button>
      )}
      <button class={`isl-btn leave${leave.holding ? " holding" : ""}`} aria-label={tr("Hang up (hold)", "Raccrocher (maintenir)")} {...leave.handlers}>
        <HangUpIcon />
      </button>
    </div>
  );
}

const EXIT_MS = 380;

/**
 * The island with its motion: it drops in, morphs (springs) when it switches between call,
 * message and event, and shrinks away into the top of the screen when there is nothing left.
 */
export function DiscordIsland({ onOpen }: { onOpen(): void }) {
  const calm = useCalm();
  const node = useIslandView(onOpen);
  const key = node ? String(node.key) : null;
  const wrap = useRef<HTMLDivElement>(null);
  const last = useRef<{ key: string | null; w: number; h: number }>({ key: null, w: 0, h: 0 });
  const [ghost, setGhost] = useState<{ w: number; h: number } | null>(null);
  // Morph: the previous view was another one (not appearing from nothing). Decided while rendering
  // the new view, so its first frame already has the right animation.
  const morphRef = useRef(false);
  if (key !== last.current.key) morphRef.current = !!key && !!last.current.key;
  const morph = morphRef.current;

  useLayoutEffect(() => {
    const prev = last.current;
    const el = wrap.current?.querySelector<HTMLElement>(".island:not(.ghost)");
    if (key !== prev.key) {
      if (!key && prev.key) setGhost({ w: prev.w, h: prev.h });
      if (key) setGhost(null);
    }
    last.current = { key, w: el?.offsetWidth ?? prev.w, h: el?.offsetHeight ?? prev.h };
  });
  useEffect(() => {
    if (!ghost) return;
    const t = setTimeout(() => setGhost(null), EXIT_MS);
    return () => clearTimeout(t);
  }, [ghost]);

  return (
    <div ref={wrap} class={`isl-wrap${calm ? " calm" : ""}`}>
      {node
        ? cloneElement(node, { class: `${(node.props as { class?: string }).class ?? ""}${morph ? " morph" : ""}` })
        : ghost && <div class="island ghost" style={{ width: `${ghost.w}px`, height: `${ghost.h}px` }} aria-hidden="true" />}
    </div>
  );
}
