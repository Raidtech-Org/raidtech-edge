import { useEffect, useReducer, useState } from "preact/hooks";
import { DISCORD_ID, type DiscordDm, type DiscordFriend, type DiscordMessage, type DiscordNotification, type DiscordPlaces, type DiscordState } from "@raidtech/protocol";
import { loadPref } from "../../hooks.ts";
import { HUB_HTTP, hub } from "../../hub.ts";
import { tr } from "../../i18n.ts";
import { HeadphonesIcon, MicIcon } from "../../icons.tsx";
import type { ModuleAlert, ModuleGlance } from "../types.ts";

/**
 * Discord state shared by the view, the dock badge and the home card:
 * one subscription and one initial request, whatever the number of components.
 */
let state: DiscordState | undefined;
let messages: DiscordMessage[] = [];
let notifications: DiscordNotification[] = [];
/** Favorite people, and the voice channel they are in. */
let friends: DiscordFriend[] = [];
/** Notifications that arrived since the page loaded, shown as pop-ups for a few seconds. */
let popups: DiscordNotification[] = [];
let started = false;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((cb) => cb());

function refresh() {
  if (hub.status !== "online" || !hub.hasModule(DISCORD_ID)) return;
  hub.request<DiscordState>(DISCORD_ID, "state").then((s) => {
    state = s;
    emit();
  }, () => {});
  hub.request<DiscordMessage[]>(DISCORD_ID, "messages").then((m) => {
    messages = m;
    emit();
  }, () => {});
  hub.request<DiscordNotification[]>(DISCORD_ID, "notifications").then((n) => {
    notifications = n;
    emit();
  }, () => {});
  hub.request<DiscordFriend[]>(DISCORD_ID, "friends").then((f) => {
    friends = f ?? [];
    emit();
  }, () => {});
}

/** Streamer mode's preference: no message or name readable on the Xeneon. */
export const STREAMER = "discord.streamer";
export const isStreamer = () => loadPref(STREAMER, false);

/** Being told when a friend comes to voice or a favorite channel opens (a setting, on by default). */
export const VOICE_ALERTS = "discord.voiceAlerts";

export const POPUP_MS = 6000;
/** An invitation to join: time to decide. */
const VOICE_POPUP_MS = 10_000;
export const popupMs = (n: DiscordNotification) => (n.kind === "voice" ? VOICE_POPUP_MS : POPUP_MS);

function pop(n: DiscordNotification) {
  popups = [...popups.filter((x) => x.id !== n.id), n].slice(-3);
  setTimeout(() => dismissPopup(n.id), popupMs(n));
}

export function dismissPopup(id: string) {
  popups = popups.filter((p) => p.id !== id);
  emit();
}

/** A notification tapped outside the module (island): the Discord view opens it when it shows up. */
let openRequest: DiscordNotification | undefined;

export function requestOpen(n: DiscordNotification) {
  openRequest = n;
  dismissPopup(n.id);
}

export function takeOpenRequest() {
  const n = openRequest;
  openRequest = undefined;
  return n;
}

/**
 * The conversation is on screen: its pop-ups close and the hub clears its notifications
 * (only asked when there is something to clear).
 */
export function markSeen(channelId: string) {
  const has = (n: DiscordNotification) => n.channelId === channelId && n.kind !== "call" && n.kind !== "voice";
  if (popups.some(has)) {
    popups = popups.filter((n) => !has(n));
    emit();
  }
  const dmUnread = !!dms?.some((d) => d.id === channelId && d.unread > 0);
  if (notifications.some(has) || dmUnread) hub.request(DISCORD_ID, "seen", { channelId }).catch(() => {});
}

function start() {
  if (started) return;
  started = true;
  hub.on<DiscordState>(DISCORD_ID, "state", (s) => {
    state = s;
    emit();
  });
  hub.on<DiscordMessage[]>(DISCORD_ID, "messages", (m) => {
    messages = m;
    emit();
  });
  hub.on<DiscordMessage>(DISCORD_ID, "message", (m) => {
    const i = messages.findIndex((x) => x.id === m.id);
    messages = i >= 0 ? messages.map((x) => (x.id === m.id ? m : x)) : [...messages, m].slice(-100);
    emit();
  });
  hub.on<DiscordNotification>(DISCORD_ID, "notification", (n) => {
    notifications = [n, ...notifications.filter((x) => x.id !== n.id)].slice(0, 50);
    // Calls get their own banner (state.ringing); the rest pop up briefly.
    if (n.kind !== "call") pop(n);
    emit();
  });
  hub.on<DiscordNotification>(DISCORD_ID, "voice-alert", (n) => {
    // Only a pop-up: not something to read later, the favorites page tells who is there now.
    if (!loadPref(VOICE_ALERTS, true)) return;
    pop(n);
    emit();
  });
  hub.on<DiscordFriend[]>(DISCORD_ID, "friends", (f) => {
    friends = f;
    // Left before we answered: nothing to join any more.
    popups = popups.filter((p) => !p.voice?.friend || f.some((x) => x.id === p.voice!.userId && x.voice));
    emit();
  });
  hub.on<DiscordNotification[]>(DISCORD_ID, "notifications", (list) => {
    notifications = list;
    popups = popups.filter((p) => p.kind === "voice" || list.some((n) => n.id === p.id));
    emit();
  });
  hub.on<{ id: string }>(DISCORD_ID, "message-deleted", ({ id }) => {
    messages = messages.filter((x) => x.id !== id);
    emit();
  });
  hub.onStatus(() => {
    if (hub.status === "online") refresh();
    else {
      state = undefined;
      emit();
    }
  });
  refresh();
}

export function useDiscord() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    start();
    const cb = () => bump(undefined);
    listeners.add(cb);
    // An update may have landed between our first render and this subscription.
    cb();
    return () => listeners.delete(cb);
  }, []);
  return { state, messages, notifications, popups, friends };
}

/**
 * Favorite and recent voice channels with who is inside. Refreshed when they change,
 * when our own channel changes, and every 20 s while shown (occupancy moves).
 */
export function usePlaces(channelId: string | undefined) {
  const [places, setPlaces] = useState<DiscordPlaces>();
  useEffect(() => {
    let alive = true;
    const load = () =>
      hub.request<DiscordPlaces>(DISCORD_ID, "places", undefined, 15_000).then(
        (p) => alive && setPlaces(p),
        () => {},
      );
    load();
    const off = hub.on(DISCORD_ID, "places-changed", load);
    const timer = setInterval(load, 20_000);
    return () => {
      alive = false;
      off();
      clearInterval(timer);
    };
  }, [channelId]);
  return places;
}

/** Known DMs (most recent first), shared by the server column badge and the DM list. */
let dms: DiscordDm[] | undefined;
const dmListeners = new Set<() => void>();
let dmsStarted = false;

function loadDms() {
  hub.request<DiscordDm[]>(DISCORD_ID, "dms", undefined, 10_000).then(
    (d) => {
      dms = d;
      dmListeners.forEach((cb) => cb());
    },
    () => {},
  );
}

export function useDms() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!dmsStarted) {
      dmsStarted = true;
      hub.on(DISCORD_ID, "dms-changed", loadDms);
      hub.onStatus(() => hub.status === "online" && loadDms());
    }
    const cb = () => bump(undefined);
    dmListeners.add(cb);
    loadDms();
    return () => dmListeners.delete(cb);
  }, []);
  return dms;
}

const DeafIcon = () => HeadphonesIcon({ off: true });
const MuteIcon = () => MicIcon({ off: true });

/** Line on the Discord tile of the Edges app: the voice channel (live), else unread or what is missing. */
export function useDiscordGlance(): ModuleGlance {
  const { state } = useDiscord();
  if (!state) return null;
  if (state.status === "unconfigured") return tr("Not set up yet", "Pas encore configuré");
  if (state.status === "offline") return tr("Discord is closed", "Discord est fermé");
  if (state.status === "unauthorized") return tr("Authorization needed", "Autorisation à donner");
  if (state.status !== "ready") return null;
  const hide = isStreamer();
  if (state.ringing) return { text: hide ? tr("Incoming call", "Appel entrant") : tr(`Call: ${state.ringing.title}`, `Appel : ${state.ringing.title}`), live: true };
  const ch = state.channel;
  if (ch) {
    // A private call is named after the people in it.
    const name = hide && !ch.guildId ? tr("Private call", "Appel privé") : ch.name;
    const n = ch.users.length;
    return {
      text: `${name} · ${n === 1 ? tr("1 in voice", "1 en vocal") : tr(`${n} in voice`, `${n} en vocal`)}`,
      live: true,
      image: ch.guildIcon ? HUB_HTTP + ch.guildIcon : undefined,
      label: name,
      people: ch.users.map((u) => ({
        name: u.name,
        avatar: u.avatar ? HUB_HTTP + u.avatar : undefined,
        speaking: u.speaking && !u.mute && !u.deaf,
      })),
    };
  }
  if (state.unread > 0) return state.unread === 1 ? tr("1 unread", "1 non lu") : tr(`${state.unread} unread`, `${state.unread} non lus`);
  return tr("Not in a voice channel", "Pas en vocal");
}

/**
 * Red badge on the dock / home card: with the headset or mic icon while the sound or the mic
 * is cut; a plain dot for a call ringing or unread DMs/mentions.
 */
export function useDiscordAlert(): ModuleAlert {
  const { state } = useDiscord();
  if (state?.status !== "ready") return false;
  if (state.deaf) return { icon: DeafIcon, key: "deaf", label: tr("Deafened", "Son coupé") };
  if (state.mute) return { icon: MuteIcon, key: "mute", label: tr("Muted", "Micro coupé") };
  return !!state.ringing || state.unread > 0;
}
