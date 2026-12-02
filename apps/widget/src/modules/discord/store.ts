import { useEffect, useReducer, useState } from "preact/hooks";
import { DISCORD_ID, type DiscordDm, type DiscordMessage, type DiscordNotification, type DiscordPlaces, type DiscordState } from "@raidtech/protocol";
import { hub } from "../../hub.ts";

/**
 * Discord state shared by the view, the dock badge and the home card:
 * one subscription and one initial request, whatever the number of components.
 */
let state: DiscordState | undefined;
let messages: DiscordMessage[] = [];
let notifications: DiscordNotification[] = [];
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
}

const POPUP_MS = 6000;

export function dismissPopup(id: string) {
  popups = popups.filter((p) => p.id !== id);
  emit();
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
    if (n.kind !== "call") {
      popups = [...popups.filter((x) => x.id !== n.id), n].slice(-3);
      setTimeout(() => dismissPopup(n.id), POPUP_MS);
    }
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
  return { state, messages, notifications, popups };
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

/** Red dot on the dock / home card while the mic or the sound is cut. */
export function useDiscordAlert(): boolean {
  const { state } = useDiscord();
  // Mic/sound cut, a call ringing, or unread DMs/mentions.
  return state?.status === "ready" && (state.mute || state.deaf || !!state.ringing || state.unread > 0);
}
