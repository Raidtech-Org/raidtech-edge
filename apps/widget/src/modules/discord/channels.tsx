import { useEffect, useRef, useState } from "preact/hooks";
import type {
  DiscordDm,
  DiscordDmInfo,
  DiscordDmMember,
  DiscordGuild,
  DiscordGuildChannels,
  DiscordMiniUser,
  DiscordPlaces,
  DiscordState,
  DiscordVoiceChannelInfo,
} from "@raidtech/protocol";
import { HUB_HTTP } from "../../hub.ts";
import { tr } from "../../i18n.ts";
import { CloseIcon, GridIcon, HashIcon, HeadphonesIcon, MessageIcon, PeopleIcon, PinIcon, StarIcon } from "../../icons.tsx";
import { ago } from "./extras.tsx";
import { ChooseFriends, FriendButton, FriendsSection, FriendsSheet } from "./friends.tsx";
import { Avatar, ChannelAlertButton, FavoriteButton, Sheet, useDiscordCall } from "./parts.tsx";
import { useDms } from "./store.ts";

const ignore = () => {};
export const FAVORITES = "favorites";
export const DMS = "dms";

let guildCache: DiscordGuild[] | undefined;

export function useGuilds() {
  const call = useDiscordCall();
  const [guilds, setGuilds] = useState(guildCache);
  useEffect(() => {
    call<DiscordGuild[]>("guilds", undefined, 10_000).then((g) => setGuilds((guildCache = g)), ignore);
  }, []);
  return guilds;
}

/** Voice + text channels of a server, refreshed while shown (who is inside moves). */
function useGuildChannels(guildId: string | null, channelId: string | undefined) {
  const call = useDiscordCall();
  const [data, setData] = useState<{ id: string; channels: DiscordGuildChannels } | null>(null);
  useEffect(() => {
    if (!guildId) return;
    let alive = true;
    const load = () =>
      call<DiscordGuildChannels>("channels", { guildId }, 20_000).then((channels) => alive && setData({ id: guildId, channels }), ignore);
    load();
    const timer = setInterval(load, 12_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [guildId, channelId]);
  return data?.id === guildId ? data.channels : null;
}

function GuildIcon({ src, name }: { src?: string; name?: string }) {
  return src ? (
    <img class="dc-gicon" src={HUB_HTTP + src} alt="" loading="lazy" draggable={false} />
  ) : (
    <span class="dc-gicon letter">{(name ?? "?").replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2) || "?"}</span>
  );
}

function PinButton({ guildId, pinned, label }: { guildId: string; pinned: boolean; label?: boolean }) {
  const call = useDiscordCall();
  return (
    <button
      class={`dc-pin${pinned ? " on" : ""}${label ? " labeled" : ""}`}
      aria-pressed={pinned}
      aria-label={pinned ? tr("Unpin from the top of the menu", "Détacher du haut du menu") : tr("Pin to the top of the menu", "Épingler en haut du menu")}
      onClick={(e) => {
        e.stopPropagation();
        call("pin-guild", { guildId, value: !pinned }).catch(ignore);
      }}
    >
      <PinIcon filled={pinned} />
      {label && <span>{pinned ? tr("Pinned", "Épinglé") : tr("Pin", "Épingler")}</span>}
    </button>
  );
}

/** Every server, as big tiles: tap to open, pin to keep it at the top. */
function ServersMenu(props: { guilds?: DiscordGuild[]; pinned: string[]; onPick(id: string): void; onClose(): void }) {
  const pinned = props.guilds?.filter((g) => props.pinned.includes(g.id)) ?? [];
  const others = props.guilds?.filter((g) => !props.pinned.includes(g.id)) ?? [];
  const tile = (g: DiscordGuild) => (
    <div key={g.id} class="dc-stile" role="button" onClick={() => props.onPick(g.id)}>
      <GuildIcon src={g.icon} name={g.name} />
      <span>{g.name}</span>
      <PinButton guildId={g.id} pinned={props.pinned.includes(g.id)} />
    </div>
  );
  return (
    <Sheet title={tr("Servers", "Serveurs")} onClose={props.onClose} wide>
      {!props.guilds ? (
        <p class="dc-side-hint">{tr("Loading…", "Chargement…")}</p>
      ) : (
        <>
          <p class="dc-side-hint">
            {tr(
              "The left column shows your recent servers (where you joined a channel or opened a chat). Tap a server's pin to keep it at the top of this menu.",
              "La colonne de gauche montre tes serveurs récents (ceux où tu as rejoint un salon ou ouvert un chat). Touche l'épingle d'un serveur pour le garder en haut de ce menu.",
            )}
          </p>
          {pinned.length > 0 && (
            <section>
              <h4 class="dc-cat">{tr("Pinned", "Épinglés")}</h4>
              <div class="dc-stiles">{pinned.map(tile)}</div>
            </section>
          )}
          <section>
            {pinned.length > 0 && <h4 class="dc-cat">{tr("Other servers", "Autres serveurs")}</h4>}
            <div class="dc-stiles">{others.map(tile)}</div>
          </section>
        </>
      )}
    </Sheet>
  );
}

/** Column of servers: favorites, DMs, the server menu, then the recent servers. */
function ServerColumn(props: {
  guilds?: DiscordGuild[];
  recent: string[];
  selected: string;
  currentGuildId?: string;
  dmUnread: number;
  onSelect(id: string): void;
  onMenu(): void;
}) {
  const { guilds, recent } = props;
  let shown = recent.map((id) => guilds?.find((g) => g.id === id)).filter((g) => g !== undefined);
  // The open server and the one we are talking in stay reachable even when not recent yet.
  for (const id of [props.currentGuildId, props.selected]) {
    const g = id && !shown.some((s) => s.id === id) ? guilds?.find((x) => x.id === id) : undefined;
    if (g) shown = [...shown, g];
  }
  return (
    <nav class="dc-servers">
      <button class={`dc-server${props.selected === FAVORITES ? " active" : ""}`} onClick={() => props.onSelect(FAVORITES)} aria-label={tr("Favorites and recent", "Favoris et récents")}>
        <span class="dc-gicon special fav">
          <StarIcon filled />
        </span>
      </button>
      <button class={`dc-server${props.selected === DMS ? " active" : ""}`} onClick={() => props.onSelect(DMS)} aria-label={tr("Direct messages", "Messages privés")}>
        <span class="dc-gicon special">
          <MessageIcon />
        </span>
        {props.dmUnread > 0 && <span class="dc-server-badge">{props.dmUnread > 9 ? "9+" : props.dmUnread}</span>}
      </button>
      <button class="dc-server" onClick={props.onMenu} aria-label={tr("All servers", "Tous les serveurs")}>
        <span class="dc-gicon special">
          <GridIcon />
        </span>
      </button>
      <span class="dc-servers-sep" />
      {shown.map((g) => (
        <button
          key={g.id}
          class={`dc-server${props.selected === g.id ? " active" : ""}${props.currentGuildId === g.id ? " current" : ""}${!recent.includes(g.id) ? " temp" : ""}`}
          onClick={() => props.onSelect(g.id)}
          aria-label={g.name}
        >
          <GuildIcon src={g.icon} name={g.name} />
        </button>
      ))}
    </nav>
  );
}

function Faces({ users, count }: { users: DiscordVoiceChannelInfo["users"]; count: number }) {
  if (count === 0) return <span class="dc-faces-empty">{tr("Nobody", "Personne")}</span>;
  return (
    <span class="dc-faces">
      {users.slice(0, 5).map((u) => (
        <Avatar key={u.id} src={u.avatar} name={u.name} class={u.streaming ? "live" : ""} />
      ))}
      {count > Math.min(users.length, 5) && <span class="dc-faces-more">+{count - Math.min(users.length, 5)}</span>}
    </span>
  );
}

/** A voice channel as a big touch card: name, faces, Join. */
function VoiceCard(props: {
  info: DiscordVoiceChannelInfo;
  state: DiscordState;
  showGuild?: boolean;
  onJoined(): void;
  /** Favorites: press and hold to drag (see FavoriteGrid). */
  drag?: { handlers: Record<string, unknown>; dragging: boolean; lifted: boolean; style?: Record<string, string>; swallowClick(): boolean };
}) {
  const { info, state, drag } = props;
  const call = useDiscordCall();
  const [joining, setJoining] = useState(false);
  const current = state.channel?.id === info.id;
  const full = info.userLimit > 0 && info.count >= info.userLimit;
  const live = info.users.some((u) => u.streaming);
  const join = () => {
    if (drag?.swallowClick()) return;
    if (current) return props.onJoined();
    if (joining) return;
    setJoining(true);
    call("join", { channelId: info.id }, 20_000)
      .then(props.onJoined, ignore)
      .finally(() => setJoining(false));
  };
  return (
    <div
      class={`dc-vcard${current ? " current" : ""}${drag?.lifted ? " lifted" : ""}${drag?.dragging ? " dragging" : ""}`}
      role="button"
      data-fav={info.id}
      style={drag?.style}
      onClick={join}
      {...drag?.handlers}
    >
      <div class="dc-vcard-top">
        {props.showGuild && <GuildIcon src={info.guildIcon} name={info.guild} />}
        <span class="dc-vcard-title">
          <strong>
            <HeadphonesIcon />
            {info.name}
          </strong>
          {props.showGuild && info.guild && <small>{info.guild}</small>}
        </span>
        {live && <span class="dc-live">{tr("LIVE", "EN DIRECT")}</span>}
        {drag && <ChannelAlertButton channelId={info.id} on={!state.quietChannels?.includes(info.id)} />}
        <FavoriteButton channelId={info.id} favorite={state.favorites.includes(info.id)} />
      </div>
      <div class="dc-vcard-bottom">
        <Faces users={info.users} count={info.count} />
        {info.userLimit > 0 && <span class={`dc-limit${full ? " full" : ""}`}>{`${info.count}/${info.userLimit}`}</span>}
        <span class={`dc-join${current ? " here" : ""}`}>{current ? tr("You're here", "Tu y es") : joining ? tr("Joining…", "Connexion…") : tr("Join", "Rejoindre")}</span>
      </div>
    </div>
  );
}

/** Who is in the call of each recent DM / group, refreshed while the list is shown. */
function useDmCalls(channelId: string | undefined) {
  const call = useDiscordCall();
  const [calls, setCalls] = useState<Record<string, DiscordMiniUser[]>>({});
  useEffect(() => {
    let alive = true;
    const load = () => call<Record<string, DiscordMiniUser[]>>("dm-calls", undefined, 20_000).then((c) => alive && setCalls(c), ignore);
    load();
    const timer = setInterval(load, 10_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [channelId]);
  return calls;
}

/** Everyone in a DM / group that Discord let us see, the people in its call first. */
export function MembersSheet({ channelId, onClose, onJoined }: { channelId: string; onClose(): void; onJoined?(): void }) {
  const call = useDiscordCall();
  const [info, setInfo] = useState<DiscordDmInfo | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => call<DiscordDmInfo>("dm-info", { channelId }, 15_000).then((i) => alive && setInfo(i), ignore);
    load();
    const timer = setInterval(load, 8000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [channelId]);
  const inCall = info?.members.filter((m) => m.inCall) ?? [];
  const others = info?.members.filter((m) => !m.inCall) ?? [];
  const row = (m: DiscordDmMember) => (
    <div key={m.id} class={`dc-member${m.inCall ? " in-call" : ""}`}>
      <Avatar src={m.avatar} name={m.name} />
      <strong>
        {m.name}
        {m.self && <em> {tr("(you)", "(toi)")}</em>}
      </strong>
      {m.inCall && (
        <span class="dc-member-call">
          <HeadphonesIcon /> {tr("In voice", "En vocal")}
        </span>
      )}
      {!m.self && <FriendButton userId={m.id} />}
    </div>
  );
  return (
    <Sheet title={info?.name ?? tr("Members", "Membres")} onClose={onClose} wide>
      {!info ? (
        <p class="dc-side-hint">{tr("Loading…", "Chargement…")}</p>
      ) : (
        <>
          {inCall.length > 0 && (
            <section>
              <div class="dc-member-head">
                <h4 class="dc-cat">{tr("In voice", "En vocal")} · {inCall.length}</h4>
                {!inCall.some((m) => m.self) && (
                  <button
                    class="dc-chip strong"
                    onClick={() =>
                      call("join", { channelId }, 20_000).then(() => {
                        onClose();
                        onJoined?.();
                      }, ignore)
                    }
                  >
                    {tr("Join the call", "Rejoindre l'appel")}
                  </button>
                )}
              </div>
              <div class="dc-members">{inCall.map(row)}</div>
            </section>
          )}
          <section>
            <h4 class="dc-cat">{info.group ? tr("Group members", "Membres du groupe") : tr("Conversation with", "Conversation avec")}</h4>
            {others.length === 0 ? <p class="dc-side-hint">{tr("Nobody else yet.", "Personne d'autre pour l'instant.")}</p> : <div class="dc-members">{others.map(row)}</div>}
          </section>
          {info.group && (
            <p class="dc-side-hint">
              {tr(
                "Discord does not give apps the member list of a group: it fills up with messages, calls and people added to the group.",
                "Discord ne donne pas la liste des membres d'un groupe à ses applications : elle se complète avec les messages, les appels et les ajouts au groupe.",
              )}
            </p>
          )}
        </>
      )}
    </Sheet>
  );
}

/** Known DMs: Discord cannot list them, so they appear as messages and calls come in. */
function DmList(props: { dms?: DiscordDm[]; state: DiscordState; onRead(): void; onJoined(): void; onMembers(channelId: string): void }) {
  const { dms, state, onRead, onJoined } = props;
  const call = useDiscordCall();
  const calls = useDmCalls(state.channel?.id);
  if (!dms) return <p class="dc-hint">{tr("Loading…", "Chargement…")}</p>;
  return (
    <>
      {dms.length === 0 ? (
        <p class="dc-hint">{tr("No conversation yet.", "Aucune conversation pour l'instant.")}</p>
      ) : (
        <div class="dc-dms">
          {dms.map((d) => (
            <div
              key={d.id}
              class={`dc-dm${state.chat?.id === d.id ? " on" : ""}${d.unread ? " unread" : ""}`}
              role="button"
              onClick={() => call("chat", { channelId: d.id, name: d.name }, 10_000).then(onRead, ignore)}
            >
              {d.group ? (
                <span class="dc-avatar dc-avatar-group">
                  <PeopleIcon />
                </span>
              ) : (
                <Avatar src={d.icon} name={d.name} />
              )}
              <span class="dc-dm-text">
                <strong>{d.name}</strong>
                {calls[d.id] ? (
                  <small class="dc-dm-incall">
                    <HeadphonesIcon /> {tr("In a call: ", "En appel : ")}{calls[d.id]!.map((u) => u.name).join(", ")}
                  </small>
                ) : (
                  d.preview && <small>{d.preview}</small>
                )}
              </span>
              {calls[d.id] && (
                <span class="dc-faces">
                  {calls[d.id]!.slice(0, 4).map((u) => (
                    <Avatar key={u.id} src={u.avatar} name={u.name} />
                  ))}
                </span>
              )}
              <span class="dc-dm-side">
                {d.lastAt > 0 && <time>{ago(d.lastAt)}</time>}
                {d.unread > 0 && <span class="dc-dm-count">{d.unread > 9 ? "9+" : d.unread}</span>}
              </span>
              {calls[d.id] && state.channel?.id !== d.id && (
                <button
                  class="dc-join"
                  onClick={(e) => {
                    e.stopPropagation();
                    call("join", { channelId: d.id }, 20_000).then(onJoined, ignore);
                  }}
                >
                  {tr("Join", "Rejoindre")}
                </button>
              )}
              <button
                class="dc-icon-btn"
                aria-label={tr("Members", "Membres")}
                onClick={(e) => {
                  e.stopPropagation();
                  props.onMembers(d.id);
                }}
              >
                <PeopleIcon />
              </button>
              <button
                class="dc-icon-btn"
                aria-label={tr("Remove from the list", "Retirer de la liste")}
                onClick={(e) => {
                  e.stopPropagation();
                  call("forget-dm", { channelId: d.id }).catch(ignore);
                }}
              >
                <CloseIcon />
              </button>
            </div>
          ))}
        </div>
      )}
      <p class="dc-hint small">
        {tr(
          "Discord does not list your conversations: one shows up here as soon as you get a direct message or a call (when the Discord window is not in front), or when you open it from a notification.",
          "Discord ne donne pas la liste de tes conversations : une conversation apparaît ici dès que tu reçois un message privé ou un appel (quand la fenêtre Discord n'est pas au premier plan), ou que tu l'ouvres depuis une notification.",
        )}
      </p>
    </>
  );
}

const HOLD_MS = 450;
/** A finger moving more than this before the hold fires is scrolling, not dragging. */
const SLOP = 12;

/**
 * Favorite voice channels: tap to join; press and hold (or long click) to lift a card, then drag
 * it to its new place. The new order is shown at once and saved by the hub.
 */
function FavoriteGrid({ favs, state, onJoined }: { favs: DiscordVoiceChannelInfo[]; state: DiscordState; onJoined(): void }) {
  const call = useDiscordCall();
  const grid = useRef<HTMLDivElement>(null);
  /** Order shown until the hub confirms a move. */
  const [order, setOrder] = useState<string[] | null>(null);
  /** The drag: the cards never move in the DOM meanwhile (that would lose the finger), they slide. */
  const [drag, setDrag] = useState<{ id: string; from: number; to: number; dx: number; dy: number } | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const live = useRef<{
    id: string;
    x: number;
    y: number;
    timer?: number;
    dragging: boolean;
    /** Screen pixels per CSS pixel (the module may be zoomed). */
    scale: number;
    /** Slots (card rectangles, in order) when the drag started. */
    slots: DOMRect[];
    from: number;
    to: number;
  } | null>(null);
  const swallow = useRef(false);

  // The hub's order wins once it has caught up.
  const ids = favs.map((f) => f.id).join();
  useEffect(() => setOrder(null), [ids]);
  const shown = (order ?? favs.map((f) => f.id)).map((id) => favs.find((f) => f.id === id)).filter((f) => f !== undefined);

  /** Slot nearest to the finger. */
  const slotAt = (x: number, y: number, slots: DOMRect[]) => {
    let best = 0;
    let bestD = Infinity;
    slots.forEach((r, i) => {
      const d = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2));
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  };

  // Follow the finger on the whole window (a card under the finger may slide away).
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const l = live.current;
      if (!l) return;
      if (!l.dragging) {
        if (Math.hypot(e.clientX - l.x, e.clientY - l.y) > SLOP) cancel();
        return;
      }
      l.to = slotAt(e.clientX, e.clientY, l.slots);
      setDrag({ id: l.id, from: l.from, to: l.to, dx: (e.clientX - l.x) / l.scale, dy: (e.clientY - l.y) / l.scale });
    };
    const up = () => {
      const l = live.current;
      if (!l) return;
      cancel();
      if (!l.dragging) return;
      swallow.current = true; // the release must not join the channel
      setTimeout(() => (swallow.current = false), 350);
      setDrag(null);
      if (l.to !== l.from) {
        const current = order ?? favs.map((f) => f.id);
        const next = current.filter((x) => x !== l.id);
        next.splice(l.to, 0, l.id);
        setOrder(next);
        call("move-favorite", { channelId: l.id, offset: l.to - l.from }).catch(() => setOrder(null));
      }
    };
    // While dragging, the page must not scroll under the finger.
    const block = (e: TouchEvent) => live.current?.dragging && e.cancelable && e.preventDefault();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("touchmove", block, { passive: false });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("touchmove", block);
    };
  });

  const cancel = () => {
    clearTimeout(live.current?.timer);
    live.current = null;
    setPressed(null);
  };

  const handlers = (id: string) => ({
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
      cancel();
      setPressed(id);
      const l: NonNullable<typeof live.current> = { id, x: e.clientX, y: e.clientY, dragging: false, scale: 1, slots: [], from: 0, to: 0 };
      l.timer = window.setTimeout(() => {
        if (live.current !== l) return;
        const cards = [...(grid.current?.querySelectorAll<HTMLElement>("[data-fav]") ?? [])];
        l.slots = cards.map((c) => c.getBoundingClientRect());
        l.from = l.to = cards.findIndex((c) => c.dataset.fav === id);
        const el = cards[l.from];
        l.scale = el ? el.getBoundingClientRect().width / (el.offsetWidth || 1) || 1 : 1;
        l.dragging = true;
        setPressed(null);
        setDrag({ id, from: l.from, to: l.to, dx: 0, dy: 0 });
        navigator.vibrate?.(15);
      }, HOLD_MS);
      live.current = l;
    },
    onContextMenu: (e: Event) => e.preventDefault(),
  });

  /** Where card `i` slides while the dragged one goes from `from` to `to`. */
  const slide = (i: number): Record<string, string> | undefined => {
    const l = live.current;
    if (!drag || !l || i === drag.from) return undefined;
    let j = i;
    if (drag.from < drag.to && i > drag.from && i <= drag.to) j = i - 1;
    else if (drag.from > drag.to && i >= drag.to && i < drag.from) j = i + 1;
    if (j === i) return { transform: "" };
    const a = l.slots[i]!;
    const b = l.slots[j]!;
    return { transform: `translate(${(b.left - a.left) / l.scale}px, ${(b.top - a.top) / l.scale}px)` };
  };

  return (
    <div class={`dc-vgrid${drag ? " sorting" : ""}`} ref={grid}>
      {shown.map((info, i) => (
        <VoiceCard
          key={info.id}
          info={info}
          state={state}
          showGuild
          onJoined={onJoined}
          drag={{
            handlers: handlers(info.id),
            dragging: drag?.id === info.id,
            lifted: pressed === info.id,
            style: drag?.id === info.id ? { transform: `translate(${drag.dx}px, ${drag.dy}px) scale(1.03)` } : slide(i),
            swallowClick: () => swallow.current,
          }}
        />
      ))}
    </div>
  );
}

export function ChannelsView(props: {
  state: DiscordState;
  guilds?: DiscordGuild[];
  selected: string;
  onSelect(id: string): void;
  places?: DiscordPlaces;
  /** After joining a voice channel or picking a text channel. */
  onJoined(): void;
  onReadText(): void;
  onMembers(channelId: string): void;
}) {
  const { state, selected } = props;
  const call = useDiscordCall();
  const dms = useDms();
  const [menu, setMenu] = useState(false);
  const [picking, setPicking] = useState(false);
  const dmUnread = dms?.reduce((n, d) => n + d.unread, 0) ?? 0;
  const isFav = selected === FAVORITES;
  const isDms = selected === DMS;
  const channels = useGuildChannels(isFav || isDms ? null : selected, state.channel?.id);
  const guild = props.guilds?.find((g) => g.id === selected);
  const pinned = state.pinnedGuilds ?? [];

  let title: preact.ComponentChildren;
  let body: preact.ComponentChildren;
  if (isDms) {
    title = (
      <div class="dc-channels-head">
        <h3 class="dc-channels-title">{tr("Direct messages", "Messages privés")}</h3>
        {dmUnread > 0 && (
          <button class="dc-chip" onClick={() => call("clear-notifications", { direct: true }).catch(ignore)}>
            {tr("Mark all as read", "Tout marquer comme lu")}
          </button>
        )}
      </div>
    );
    body = <DmList dms={dms} state={state} onRead={props.onReadText} onJoined={props.onJoined} onMembers={props.onMembers} />;
  } else if (isFav) {
    title = (
      <div class="dc-channels-head">
        <h3 class="dc-channels-title">{tr("Favorites and recent", "Favoris et récents")}</h3>
        <ChooseFriends onClick={() => setPicking(true)} />
      </div>
    );
    const favs = props.places?.favorites ?? [];
    const recents = (props.places?.recents ?? []).filter((r) => !state.favorites.includes(r.id));
    body = !props.places ? (
      <p class="dc-hint">{tr("Loading…", "Chargement…")}</p>
    ) : (
      <>
        <FriendsSection state={state} onJoined={props.onJoined} />
        <div class="dc-cat-row">
          <h4 class="dc-cat">{tr("Channels", "Salons")}</h4>
          {favs.length > 1 && <span class="dc-cat-hint">{tr("Press and hold a favorite to move it", "Reste appuyé sur un favori pour le déplacer")}</span>}
        </div>
        {favs.length === 0 ? (
          <p class="dc-hint">{tr("Tap a channel's star to pin it here.", "Touche l'étoile d'un salon pour l'épingler ici.")}</p>
        ) : (
          <FavoriteGrid favs={favs} state={state} onJoined={props.onJoined} />
        )}
        {recents.length > 0 && <h4 class="dc-cat">{tr("Recent", "Récents")}</h4>}
        <div class="dc-vgrid">
          {recents.map((info) => (
            <VoiceCard key={info.id} info={info} state={state} showGuild onJoined={props.onJoined} />
          ))}
        </div>
        {favs.length + recents.length === 0 && <p class="dc-hint">{tr("Pick a server on the left to see its channels.", "Choisis un serveur à gauche pour voir ses salons.")}</p>}
      </>
    );
  } else {
    title = (
      <div class="dc-channels-head">
        <h3 class="dc-channels-title">{guild?.name ?? tr("Server", "Serveur")}</h3>
        <PinButton guildId={selected} pinned={pinned.includes(selected)} label />
      </div>
    );
    body = !channels ? (
      <p class="dc-hint">{tr("Loading channels…", "Chargement des salons…")}</p>
    ) : (
      <>
        <h4 class="dc-cat">{tr("Voice channels", "Salons vocaux")}</h4>
        {channels.voice.length === 0 && <p class="dc-hint">{tr("No visible voice channel.", "Aucun salon vocal visible.")}</p>}
        <div class="dc-vgrid">
          {channels.voice.map((info) => (
            <VoiceCard key={info.id} info={info} state={state} onJoined={props.onJoined} />
          ))}
        </div>
        {channels.text.length > 0 && <h4 class="dc-cat">{tr("Text channels", "Salons textuels")}</h4>}
        <div class="dc-tgrid">
          {channels.text.map((c) => (
            <button
              key={c.id}
              class={`dc-tcard${state.chat?.id === c.id ? " on" : ""}`}
              onClick={() => call("chat", { channelId: c.id }, 10_000).then(props.onReadText, ignore)}
            >
              <HashIcon />
              <span>{c.name}</span>
            </button>
          ))}
        </div>
      </>
    );
  }

  return (
    <div class="dc-channels">
      <ServerColumn
        guilds={props.guilds}
        recent={state.recentGuilds ?? []}
        selected={selected}
        currentGuildId={state.channel?.guildId}
        dmUnread={dmUnread}
        onSelect={props.onSelect}
        onMenu={() => setMenu(true)}
      />
      <div class="dc-channels-body">
        {title}
        {body}
      </div>
      {picking && <FriendsSheet onClose={() => setPicking(false)} />}
      {menu && (
        <ServersMenu
          guilds={props.guilds}
          pinned={pinned}
          onClose={() => setMenu(false)}
          onPick={(id) => {
            setMenu(false);
            props.onSelect(id);
          }}
        />
      )}
    </div>
  );
}
