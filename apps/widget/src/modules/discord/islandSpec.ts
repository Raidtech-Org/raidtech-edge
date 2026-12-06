// EdgeCord's Edge Island as a description (Raidtech Edge Hub 0.16+): the interface draws, places and animates it.
// Same views and order as the pill drawn by island.tsx for older hubs: an incoming call, a DM or mention, someone
// joining / leaving the call, else the call itself.
import { useRef } from "preact/hooks";
import type { DiscordVoiceUser } from "@raidtech/protocol";
import { loadPref } from "../../hooks.ts";
import { HUB_HTTP } from "../../hub.ts";
import { tr } from "../../i18n.ts";
import { CloseIcon, HangUpIcon, HeadphonesIcon, MicIcon, PhoneIcon } from "../../icons.tsx";
import type { IslandAction, IslandPerson, IslandSpec } from "../types.ts";
import { STREAMER } from "./DiscordView.tsx";
import { isSpeaking, useVoiceEvent } from "./island.tsx";
import { splitTitle } from "./notifs.ts";
import { useDiscordCall } from "./parts.tsx";
import { POPUP_MS, dismissPopup, requestOpen, useDiscord } from "./store.ts";

const ignore = () => {};
const pic = (src?: string) => (src ? HUB_HTTP + src : undefined);
const person = (u: DiscordVoiceUser): IslandPerson => ({ id: u.id, name: u.name, avatar: pic(u.avatar), speaking: isSpeaking(u) });

export function useDiscordIsland(): IslandSpec | null {
  const { state, popups } = useDiscord();
  const call = useDiscordCall();
  const evt = useVoiceEvent(state?.status === "ready" ? state.channel : null);
  /** Who spoke last: the slim call shows them while nobody speaks. */
  const lastSpeaker = useRef<string>();
  if (state?.status !== "ready") return null;

  const ring = state.ringing;
  if (ring) {
    const answer: IslandAction = {
      id: "answer",
      icon: PhoneIcon,
      label: tr("Answer", "Répondre"),
      tone: "accept",
      pulse: true,
      onTap: () => call("answer", { channelId: ring.channelId }, 20_000).catch(ignore),
    };
    return {
      key: "ring",
      priority: "call",
      tone: "ring",
      leading: { faces: [{ id: "caller", name: ring.title, avatar: pic(ring.icon) }] },
      title: ring.title,
      subtitle: tr("is calling you", "t'appelle"),
      actions: [
        answer,
        { id: "decline", icon: HangUpIcon, label: tr("Decline", "Refuser"), tone: "leave", onTap: () => call("ignore-call", undefined, 8000).catch(ignore) },
      ],
      // Next to other islands: the caller and Answer (a swipe up still declines).
      slim: { title: undefined, subtitle: undefined, actions: [answer] },
    };
  }

  const msg = popups[popups.length - 1];
  if (msg) {
    const { author, place } = splitTitle(msg.title);
    const dismiss = () => popups.forEach((p) => dismissPopup(p.id));
    return {
      key: `msg-${msg.id}`,
      priority: "info",
      size: "wide",
      notify: true,
      leading: { faces: [{ id: msg.id, name: msg.title, avatar: pic(msg.icon) }] },
      title: place ? `${author} · ${place}` : author,
      subtitle: msg.body || (msg.kind === "mention" ? tr("mentioned you", "t'a mentionné") : tr("New message", "Nouveau message")),
      badge: popups.length,
      progress: POPUP_MS,
      blur: loadPref(STREAMER, false),
      onOpen: () => requestOpen(msg),
      onDismiss: dismiss,
      actions: [{ id: "close", icon: CloseIcon, label: tr("Close", "Fermer"), onTap: dismiss }],
      // Next to other islands: the round avatar, the count on it, the time left as a ring around it.
      slim: { size: undefined, title: undefined, subtitle: undefined, actions: undefined },
    };
  }

  const ch = state.channel;
  if (!ch) return null;

  if (evt)
    return {
      key: `evt-${evt.key}`,
      priority: "info",
      size: "wide",
      tone: evt.kind,
      leading: { faces: [person(evt.user)] },
      title: evt.user.name,
      subtitle: evt.kind === "join" ? tr("joined the call", "a rejoint l'appel") : tr("left the call", "a quitté l'appel"),
      // Next to other islands: the round avatar with a small + or −.
      slim: { size: undefined, title: undefined, subtitle: undefined },
    };

  const speaking = ch.users.find(isSpeaking);
  if (speaking) lastSpeaker.current = speaking.id;
  const shown = speaking ?? ch.users.find((u) => u.id === lastSpeaker.current) ?? ch.users[0];
  const mic: IslandAction = state.deaf
    ? // Deafened: the button undeafens, so sound (and mic) come back from the island.
      { id: "deaf", icon: () => HeadphonesIcon({ off: true }), label: tr("Undeafen", "Réactiver le son"), tone: "danger", pressed: true, onTap: () => call("deafen").catch(ignore) }
    : {
        id: "mute",
        icon: () => MicIcon({ off: state.mute }),
        label: state.mute ? tr("Unmute", "Réactiver le micro") : tr("Mute", "Couper le micro"),
        pressed: state.mute,
        onTap: () => call("mute").catch(ignore),
      };
  return {
    key: "call",
    priority: "live",
    tone: speaking ? "live" : undefined,
    leading: { faces: ch.users.map(person) },
    timer: ch.since || undefined,
    // Next to other islands: who speaks (else who spoke last), hours:minutes and the mic; hanging up needs the full island.
    slim: { leading: { faces: shown ? [person(shown)] : [] }, timerShort: true, actions: [mic] },
    actions: [
      mic,
      {
        id: "leave",
        icon: HangUpIcon,
        label: tr("Hang up (hold)", "Raccrocher (maintenir)"),
        tone: "leave",
        onHold: () => call("leave").catch(ignore),
        holdMs: 700,
        holdHint: tr("Hold to hang up", "Maintiens pour raccrocher"),
      },
    ],
  };
}
