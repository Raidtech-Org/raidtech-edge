// EdgeCord's Edge Island as a description (Raidtech Edge Hub 0.16+): the interface draws, places and animates it.
// Same views and order as the pill drawn by island.tsx for older hubs: an incoming call, a DM or mention, someone
// joining / leaving the call, else the call itself.
import type { DiscordVoiceUser } from "@raidtech/protocol";
import { loadPref } from "../../hooks.ts";
import { HUB_HTTP } from "../../hub.ts";
import { tr } from "../../i18n.ts";
import { CloseIcon, HangUpIcon, HeadphonesIcon, MicIcon, PhoneIcon } from "../../icons.tsx";
import type { IslandPerson, IslandSpec } from "../types.ts";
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
  if (state?.status !== "ready") return null;

  const ring = state.ringing;
  if (ring)
    return {
      key: "ring",
      priority: "call",
      tone: "ring",
      leading: { faces: [{ id: "caller", name: ring.title, avatar: pic(ring.icon) }] },
      title: ring.title,
      subtitle: tr("is calling you", "t'appelle"),
      actions: [
        {
          id: "answer",
          icon: PhoneIcon,
          label: tr("Answer", "Répondre"),
          tone: "accept",
          pulse: true,
          onTap: () => call("answer", { channelId: ring.channelId }, 20_000).catch(ignore),
        },
        { id: "decline", icon: HangUpIcon, label: tr("Decline", "Refuser"), tone: "leave", onTap: () => call("ignore-call", undefined, 8000).catch(ignore) },
      ],
    };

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
    };

  return {
    key: "call",
    priority: "live",
    tone: ch.users.some(isSpeaking) ? "live" : undefined,
    leading: { faces: ch.users.map(person) },
    timer: ch.since || undefined,
    actions: [
      state.deaf
        ? // Deafened: the button undeafens, so sound (and mic) come back from the island.
          { id: "deaf", icon: () => HeadphonesIcon({ off: true }), label: tr("Undeafen", "Réactiver le son"), tone: "danger", pressed: true, onTap: () => call("deafen").catch(ignore) }
        : {
            id: "mute",
            icon: () => MicIcon({ off: state.mute }),
            label: state.mute ? tr("Unmute", "Réactiver le micro") : tr("Mute", "Couper le micro"),
            pressed: state.mute,
            onTap: () => call("mute").catch(ignore),
          },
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
