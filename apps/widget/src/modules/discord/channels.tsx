import { useEffect, useState } from "preact/hooks";
import type { DiscordDm, DiscordGuild, DiscordGuildChannels, DiscordPlaces, DiscordState, DiscordVoiceChannelInfo } from "@raidtech/protocol";
import { HUB_HTTP } from "../../hub.ts";
import { CloseIcon, GridIcon, HashIcon, HeadphonesIcon, MessageIcon, PeopleIcon, PinIcon, StarIcon } from "../../icons.tsx";
import { ago } from "./extras.tsx";
import { Avatar, FavoriteButton, Sheet, useDiscordCall } from "./parts.tsx";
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
      aria-label={pinned ? "Détacher du haut du menu" : "Épingler en haut du menu"}
      onClick={(e) => {
        e.stopPropagation();
        call("pin-guild", { guildId, value: !pinned }).catch(ignore);
      }}
    >
      <PinIcon filled={pinned} />
      {label && <span>{pinned ? "Épinglé" : "Épingler"}</span>}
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
    <Sheet title="Serveurs" onClose={props.onClose} wide>
      {!props.guilds ? (
        <p class="dc-side-hint">Chargement…</p>
      ) : (
        <>
          <p class="dc-side-hint">
            La colonne de gauche montre tes serveurs récents (ceux où tu as rejoint un salon ou ouvert un chat). Touche l'épingle d'un
            serveur pour le garder en haut de ce menu.
          </p>
          {pinned.length > 0 && (
            <section>
              <h4 class="dc-cat">Épinglés</h4>
              <div class="dc-stiles">{pinned.map(tile)}</div>
            </section>
          )}
          <section>
            {pinned.length > 0 && <h4 class="dc-cat">Autres serveurs</h4>}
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
      <button class={`dc-server${props.selected === FAVORITES ? " active" : ""}`} onClick={() => props.onSelect(FAVORITES)} aria-label="Favoris et récents">
        <span class="dc-gicon special fav">
          <StarIcon filled />
        </span>
      </button>
      <button class={`dc-server${props.selected === DMS ? " active" : ""}`} onClick={() => props.onSelect(DMS)} aria-label="Messages privés">
        <span class="dc-gicon special">
          <MessageIcon />
        </span>
        {props.dmUnread > 0 && <span class="dc-server-badge">{props.dmUnread > 9 ? "9+" : props.dmUnread}</span>}
      </button>
      <button class="dc-server" onClick={props.onMenu} aria-label="Tous les serveurs">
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
  if (count === 0) return <span class="dc-faces-empty">Personne</span>;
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
function VoiceCard(props: { info: DiscordVoiceChannelInfo; state: DiscordState; showGuild?: boolean; onJoined(): void }) {
  const { info, state } = props;
  const call = useDiscordCall();
  const [joining, setJoining] = useState(false);
  const current = state.channel?.id === info.id;
  const full = info.userLimit > 0 && info.count >= info.userLimit;
  const live = info.users.some((u) => u.streaming);
  const join = () => {
    if (current) return props.onJoined();
    if (joining) return;
    setJoining(true);
    call("join", { channelId: info.id }, 20_000)
      .then(props.onJoined, ignore)
      .finally(() => setJoining(false));
  };
  return (
    <div class={`dc-vcard${current ? " current" : ""}`} role="button" onClick={join}>
      <div class="dc-vcard-top">
        {props.showGuild && <GuildIcon src={info.guildIcon} name={info.guild} />}
        <span class="dc-vcard-title">
          <strong>
            <HeadphonesIcon />
            {info.name}
          </strong>
          {props.showGuild && info.guild && <small>{info.guild}</small>}
        </span>
        {live && <span class="dc-live">EN DIRECT</span>}
        <FavoriteButton channelId={info.id} favorite={state.favorites.includes(info.id)} />
      </div>
      <div class="dc-vcard-bottom">
        <Faces users={info.users} count={info.count} />
        {info.userLimit > 0 && <span class={`dc-limit${full ? " full" : ""}`}>{`${info.count}/${info.userLimit}`}</span>}
        <span class={`dc-join${current ? " here" : ""}`}>{current ? "Tu y es" : joining ? "Connexion…" : "Rejoindre"}</span>
      </div>
    </div>
  );
}

/** Known DMs: Discord cannot list them, so they appear as messages and calls come in. */
function DmList({ dms, state, onRead }: { dms?: DiscordDm[]; state: DiscordState; onRead(): void }) {
  const call = useDiscordCall();
  if (!dms) return <p class="dc-hint">Chargement…</p>;
  return (
    <>
      {dms.length === 0 ? (
        <p class="dc-hint">Aucune conversation pour l'instant.</p>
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
                {d.preview && <small>{d.preview}</small>}
              </span>
              <span class="dc-dm-side">
                {d.lastAt > 0 && <time>{ago(d.lastAt)}</time>}
                {d.unread > 0 && <span class="dc-dm-count">{d.unread > 9 ? "9+" : d.unread}</span>}
              </span>
              <button
                class="dc-icon-btn"
                aria-label="Retirer de la liste"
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
        Discord ne donne pas la liste de tes conversations : une conversation apparaît ici dès que tu reçois un message privé ou un appel
        (quand la fenêtre Discord n'est pas au premier plan), ou que tu l'ouvres depuis une notification.
      </p>
    </>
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
}) {
  const { state, selected } = props;
  const call = useDiscordCall();
  const dms = useDms();
  const [menu, setMenu] = useState(false);
  const isFav = selected === FAVORITES;
  const isDms = selected === DMS;
  const channels = useGuildChannels(isFav || isDms ? null : selected, state.channel?.id);
  const guild = props.guilds?.find((g) => g.id === selected);
  const pinned = state.pinnedGuilds ?? [];

  let title: preact.ComponentChildren;
  let body: preact.ComponentChildren;
  if (isDms) {
    title = <h3 class="dc-channels-title">Messages privés</h3>;
    body = <DmList dms={dms} state={state} onRead={props.onReadText} />;
  } else if (isFav) {
    title = <h3 class="dc-channels-title">Favoris et récents</h3>;
    const favs = props.places?.favorites ?? [];
    const recents = (props.places?.recents ?? []).filter((r) => !state.favorites.includes(r.id));
    body = !props.places ? (
      <p class="dc-hint">Chargement…</p>
    ) : (
      <>
        <h4 class="dc-cat">Favoris</h4>
        {favs.length === 0 ? (
          <p class="dc-hint">Touche l'étoile d'un salon pour l'épingler ici.</p>
        ) : (
          <div class="dc-vgrid">
            {favs.map((info) => (
              <VoiceCard key={info.id} info={info} state={state} showGuild onJoined={props.onJoined} />
            ))}
          </div>
        )}
        {recents.length > 0 && <h4 class="dc-cat">Récents</h4>}
        <div class="dc-vgrid">
          {recents.map((info) => (
            <VoiceCard key={info.id} info={info} state={state} showGuild onJoined={props.onJoined} />
          ))}
        </div>
        {favs.length + recents.length === 0 && <p class="dc-hint">Choisis un serveur à gauche pour voir ses salons.</p>}
      </>
    );
  } else {
    title = (
      <div class="dc-channels-head">
        <h3 class="dc-channels-title">{guild?.name ?? "Serveur"}</h3>
        <PinButton guildId={selected} pinned={pinned.includes(selected)} label />
      </div>
    );
    body = !channels ? (
      <p class="dc-hint">Chargement des salons…</p>
    ) : (
      <>
        <h4 class="dc-cat">Salons vocaux</h4>
        {channels.voice.length === 0 && <p class="dc-hint">Aucun salon vocal visible.</p>}
        <div class="dc-vgrid">
          {channels.voice.map((info) => (
            <VoiceCard key={info.id} info={info} state={state} onJoined={props.onJoined} />
          ))}
        </div>
        {channels.text.length > 0 && <h4 class="dc-cat">Salons textuels</h4>}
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
        dmUnread={dms?.reduce((n, d) => n + d.unread, 0) ?? 0}
        onSelect={props.onSelect}
        onMenu={() => setMenu(true)}
      />
      <div class="dc-channels-body">
        {title}
        {body}
      </div>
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
