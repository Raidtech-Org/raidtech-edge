import { useEffect, useRef, useState } from "preact/hooks";
import { DISCORD_ID, type DiscordNotification, type DiscordSound, type DiscordState } from "@raidtech/protocol";
import { HUB_HTTP, hub } from "../../hub.ts";
import { useSharedPref } from "../../hooks.ts";
import { locale, tr } from "../../i18n.ts";
import { BellIcon, CloseIcon, HangUpIcon, PhoneIcon, StarIcon } from "../../icons.tsx";
import { Sheet, useDiscordCall } from "./parts.tsx";
import { groupNotifications, splitTitle } from "./notifs.ts";
import { dismissPopup, useDms } from "./store.ts";

const ignore = () => {};

/**
 * Tap vs press-and-hold on one button (pointer events: works with touch and mouse).
 * `onHoldStart` fires after `ms`; `onHoldEnd` when released after a hold; `onTap` otherwise.
 * `slop`: a finger that slides further than this (px) before the end wants neither.
 * `tapOnClick`: `onTap` waits for the click. Needed when it opens something over the button: a touch sends its click
 * after pointerup, to whatever is there by then, and a panel opened on pointerup would be closed by it.
 */
export function useHold(opts: { ms?: number; slop?: number; tapOnClick?: boolean; onTap(): void; onHoldStart(): void; onHoldEnd?(): void }) {
  const timer = useRef<number>();
  const held = useRef(false);
  const from = useRef({ x: 0, y: 0 });
  /** This press was a hold or a slide: its click is not a tap. */
  const spent = useRef(false);
  const [holding, setHolding] = useState(false);
  const latest = useRef(opts);
  latest.current = opts;
  const end = (cancel: boolean) => {
    if (cancel) spent.current = true;
    clearTimeout(timer.current);
    if (timer.current === undefined && !held.current) return;
    timer.current = undefined;
    setHolding(false);
    if (held.current) {
      held.current = false;
      opts.onHoldEnd?.();
    } else if (!cancel && !opts.tapOnClick) {
      opts.onTap();
    }
  };
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      // Gone while held (another view opened, Discord closed): that is a release too, or the mic would stay open.
      if (held.current) latest.current.onHoldEnd?.();
      held.current = false;
    },
    [],
  );
  return {
    holding,
    handlers: {
      onPointerDown: (e: PointerEvent) => {
        if (e.button > 0) return;
        from.current = { x: e.clientX, y: e.clientY };
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        held.current = false;
        spent.current = false;
        setHolding(true);
        timer.current = window.setTimeout(() => {
          held.current = true;
          spent.current = true;
          timer.current = undefined;
          opts.onHoldStart();
        }, opts.ms ?? 350);
      },
      ...(opts.slop !== undefined && {
        onPointerMove: (e: PointerEvent) => {
          if (timer.current !== undefined && Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > opts.slop!) end(true);
        },
      }),
      onPointerUp: () => end(false),
      onPointerCancel: () => end(true),
      ...(opts.tapOnClick
        ? {
            // detail 0: keyboard or assistive click, no press before it.
            onClick: (e: MouseEvent) => {
              if (!spent.current || e.detail === 0) opts.onTap();
            },
          }
        : {
            // Keyboard / assistive "click" without pointer events.
            onKeyDown: (e: KeyboardEvent) => {
              if (e.key === "Enter" || e.key === " ") opts.onTap();
            },
          }),
    },
  };
}

function NotifIcon({ n }: { n: DiscordNotification }) {
  return n.icon ? (
    <img class="dc-notif-icon" src={HUB_HTTP + n.icon} alt="" draggable={false} />
  ) : (
    <span class="dc-notif-icon dc-avatar-letter">{n.title.slice(0, 1).toUpperCase()}</span>
  );
}

/** Incoming call: Discord-like banner with Answer / Ignore. */
export function CallBanner({ state }: { state: DiscordState }) {
  const call = useDiscordCall();
  const n = state.ringing;
  if (!n) return null;
  return (
    <div class="dc-ring" role="alert">
      <NotifIcon n={n} />
      <span class="dc-ring-text">
        <strong>{n.title}</strong>
        <small>{n.body || tr("is calling you…", "t'appelle…")}</small>
      </span>
      <button class="dc-ring-btn accept" onClick={() => call("answer", { channelId: n.channelId }, 20_000).catch(ignore)} aria-label={tr("Answer", "Répondre")}>
        <PhoneIcon />
      </button>
      <button class="dc-ring-btn decline" onClick={() => call("ignore-call").catch(ignore)} aria-label={tr("Ignore", "Ignorer")}>
        <HangUpIcon />
      </button>
    </div>
  );
}

/** What a voice alert says under the name. */
export const voiceText = (n: DiscordNotification) => {
  const v = n.voice!;
  const place = [v.channel, v.guild].filter(Boolean).join(" · ");
  return v.friend ? tr(`is in voice: ${place}`, `est en vocal : ${place}`) : tr(`opened ${place}`, `a ouvert ${place}`);
};

/** DMs, mentions and voice alerts popping up for a few seconds; tap to read them, or to join. */
export function Popups({ popups, onOpen }: { popups: DiscordNotification[]; onOpen(n: DiscordNotification): void }) {
  const call = useDiscordCall();
  // One popup per conversation / channel: the newest message, with how many arrived.
  const groups = groupNotifications(popups);
  if (!groups.length) return null;
  return (
    <div class="dc-popups">
      {groups.map((g) => {
        const n = g.items[0]!;
        return (
        <div key={g.channelId} class="dc-popup" role="button" onClick={() => onOpen(n)}>
          <NotifIcon n={n} />
          <span class="dc-popup-text">
            <strong>
              {n.title}
              {g.items.length > 1 && <span class="dc-inbox-count">{g.items.length}</span>}
            </strong>
            <small>{n.voice ? voiceText(n) : n.body}</small>
          </span>
          {n.voice ? (
            <button
              class="dc-popup-open join"
              onClick={(e) => {
                e.stopPropagation();
                g.items.forEach((x) => dismissPopup(x.id));
                call("join", { channelId: n.channelId }, 20_000).catch(ignore);
              }}
            >
              {tr("Join", "Rejoindre")}
            </button>
          ) : (
            <span class="dc-popup-open">{tr("Open", "Ouvrir")}</span>
          )}
          <button
            class="dc-icon-btn"
            aria-label={tr("Close", "Fermer")}
            onClick={(e) => {
              e.stopPropagation();
              g.items.forEach((x) => dismissPopup(x.id));
            }}
          >
            <CloseIcon />
          </button>
        </div>
        );
      })}
    </div>
  );
}

export const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60_000);
  if (m < 1) return tr("just now", "à l'instant");
  if (m < 60) return tr(`${m} min ago`, `il y a ${m} min`);
  const h = Math.round(m / 60);
  return h < 24 ? tr(`${h} h ago`, `il y a ${h} h`) : new Date(ms).toLocaleDateString(locale(), { day: "numeric", month: "short" });
};

/** Mentions & DMs received while the hub runs (Discord only sends them while its window is not focused). */
export function InboxSheet(props: { notifications: DiscordNotification[]; onOpen(n: DiscordNotification): void; onClose(): void }) {
  const call = useDiscordCall();
  const dms = useDms();
  useEffect(() => {
    call("notifications-read").catch(ignore);
  }, []);
  const groups = groupNotifications(props.notifications, (id) => dms?.find((d) => d.id === id)?.name);
  const clear = (channelId?: string) => call("clear-notifications", channelId ? { channelId } : undefined).catch(ignore);
  return (
    <Sheet
      title={tr("Mentions and direct messages", "Mentions et messages privés")}
      onClose={props.onClose}
      wide
      action={
        groups.length > 0 && (
          <button class="dc-chip" onClick={() => clear()}>
            {tr("Clear all", "Tout effacer")}
          </button>
        )
      }
    >
      {groups.length === 0 ? (
        <p class="dc-side-hint">
          {tr(
            "Nothing yet. Discord only sends notifications when its window is not in front.",
            "Rien pour l'instant. Discord n'envoie les notifications que quand sa fenêtre n'est pas au premier plan.",
          )}
        </p>
      ) : (
        <div class="dc-inbox">
          {groups.map((g) => {
            const latest = g.items[0]!;
            const showAuthor = !latest.direct || dms?.find((d) => d.id === g.channelId)?.group;
            return (
              <div key={g.channelId} class="dc-inbox-group">
              <button class="dc-inbox-main" onClick={() => props.onOpen(latest)}>
                <NotifIcon n={latest} />
                <span class="dc-inbox-body">
                  <span class="dc-inbox-head">
                    <strong>{g.name}</strong>
                    {g.items.length > 1 && <span class="dc-inbox-count">{g.items.length}</span>}
                    <time>{ago(latest.timestamp)}</time>
                  </span>
                  {g.items.slice(0, 3).map((n) => (
                    <small key={n.id}>
                      {n.kind === "call" ? "📞 " : ""}
                      {showAuthor && <b>{splitTitle(n.title).author} : </b>}
                      {n.body || (n.kind === "call" ? tr("Call", "Appel") : "")}
                    </small>
                  ))}
                  {g.items.length > 3 && <small class="dc-inbox-more">+ {g.items.length - 3} {tr("more", "autres")}</small>}
                </span>
              </button>
              <button class="dc-icon-btn" onClick={() => clear(g.channelId)} aria-label={tr("Clear", "Effacer")}>
                <CloseIcon />
              </button>
              </div>
            );
          })}
        </div>
      )}
    </Sheet>
  );
}

/** The bell in the stage header, with the unread count. */
export function InboxButton({ unread, onClick }: { unread: number; onClick(): void }) {
  return (
    <button class="dc-head-btn" onClick={onClick} aria-label={tr("Mentions and direct messages", "Mentions et messages privés")}>
      <BellIcon />
      {unread > 0 && <span class="dc-badge-count">{unread > 9 ? "9+" : unread}</span>}
    </button>
  );
}

const FAV_SOUNDS = "discord.soundFavorites";
/** How many favorite sounds get their own key in the column. */
const QUICK_SOUNDS = 4;
const soundKey = (s: DiscordSound) => `${s.guildId}:${s.id}`;

const useFavoriteSounds = () => useSharedPref<string[]>(FAV_SOUNDS, []);

/** Plays a sound; `played` is its key for a moment. */
function usePlaySound() {
  const call = useDiscordCall();
  const [played, setPlayed] = useState<string | null>(null);
  const play = (s: DiscordSound) => {
    setPlayed(soundKey(s));
    setTimeout(() => setPlayed((p) => (p === soundKey(s) ? null : p)), 800);
    call("play-sound", { guildId: s.guildId, soundId: s.id }).catch(ignore);
  };
  return [played, play] as const;
}

function SoundEmoji({ s }: { s: DiscordSound }) {
  return <span class="dc-sound-emoji">{s.emojiSrc ? <img src={HUB_HTTP + s.emojiSrc} alt="" draggable={false} /> : (s.emoji ?? s.name.slice(0, 2))}</span>;
}

/** Sounds as Discord last listed them, so the keys are there at once when the view opens again. */
let knownSounds: DiscordSound[] = [];

/** The first favorite sounds, one key each under the big keys. */
export function QuickSounds({ channelId }: { channelId: string }) {
  const [favs] = useFavoriteSounds();
  const [sounds, setSounds] = useState(knownSounds);
  const [played, play] = usePlaySound();
  const wanted = favs.length > 0;
  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    // Quietly: the soundboard itself says what is wrong when it is opened.
    hub.request<DiscordSound[]>(DISCORD_ID, "sounds", undefined, 15_000).then((list) => {
      if (!Array.isArray(list)) return;
      knownSounds = list;
      if (alive) setSounds(list);
    }, ignore);
    return () => {
      alive = false;
    };
  }, [wanted, channelId]);
  const keys = favs.map((k) => sounds.find((s) => soundKey(s) === k)).filter((s) => s !== undefined).slice(0, QUICK_SOUNDS);
  if (!keys.length) return null;
  return (
    <div class="dc-quick-sounds">
      {keys.map((s) => (
        <button key={soundKey(s)} class={`dc-key sound${played === soundKey(s) ? " played" : ""}`} onClick={() => play(s)} aria-label={s.name}>
          <SoundEmoji s={s} />
        </button>
      ))}
    </div>
  );
}

export function SoundboardSheet({ onClose }: { onClose(): void }) {
  const call = useDiscordCall();
  const [sounds, setSounds] = useState<DiscordSound[] | null>(null);
  const [favs, setFavs] = useFavoriteSounds();
  const [played, play] = usePlaySound();

  useEffect(() => {
    call<DiscordSound[]>("sounds", undefined, 15_000).then(setSounds, () => setSounds([]));
  }, []);

  const key = soundKey;
  const toggleFav = (s: DiscordSound) => {
    const k = key(s);
    setFavs(favs.includes(k) ? favs.filter((x) => x !== k) : [...favs, k]);
  };

  // Favorites first, then grouped by server as the hub sorted them.
  const groups: [string, DiscordSound[]][] = [];
  if (sounds) {
    // In the order they were picked: the first ones are the keys of the column.
    const fav = favs.map((k) => sounds.find((s) => key(s) === k)).filter((s) => s !== undefined);
    if (fav.length) groups.push([tr("Favorites", "Favoris"), fav]);
    for (const s of sounds) {
      const g = s.guild ?? tr("Server", "Serveur");
      const last = groups[groups.length - 1];
      if (last && last[0] === g) last[1].push(s);
      else groups.push([g, [s]]);
    }
  }

  return (
    <Sheet title="Soundboard" onClose={onClose} wide>
      {!sounds ? (
        <p class="dc-side-hint">{tr("Loading sounds…", "Chargement des sons…")}</p>
      ) : sounds.length === 0 ? (
        <p class="dc-side-hint">
          {tr(
            "No sound available (you need to be in a voice channel of a server that has sounds).",
            "Aucun son disponible (il faut être dans un salon vocal d'un serveur qui a des sons).",
          )}
        </p>
      ) : (
        <>
        <p class="dc-side-hint">
          {tr(`Star a sound: your first ${QUICK_SOUNDS} favorites get a key under the big keys.`, `Mets une étoile à un son : tes ${QUICK_SOUNDS} premiers favoris ont leur touche sous les grandes touches.`)}
        </p>
        {groups.map(([title, list]) => (
          <section key={title}>
            <h4 class="dc-cat">{title}</h4>
            <div class="dc-sounds">
              {list.map((s) => (
                <div key={key(s)} class={`dc-sound${played === key(s) ? " played" : ""}`} role="button" onClick={() => play(s)}>
                  <SoundEmoji s={s} />
                  <span class="dc-sound-name">{s.name}</span>
                  <button
                    class={`dc-sound-fav${favs.includes(key(s)) ? " on" : ""}`}
                    aria-label={tr("Favorite", "Favori")}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFav(s);
                    }}
                  >
                    <StarIcon filled={favs.includes(key(s))} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        ))}
        </>
      )}
    </Sheet>
  );
}

/** Shown once the token lacks the newer permissions (camera, screen share, notifications). */
export function MissingScopesBar() {
  const call = useDiscordCall();
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <div class="dc-scopebar">
      <span>{tr("New features: camera, screen share, mentions and direct messages.", "Nouvelles fonctions : caméra, partage d'écran, mentions et messages privés.")}</span>
      <button class="dc-scopebar-go" onClick={() => call("authorize").catch(ignore)}>
        {tr("Authorize in Discord", "Autoriser dans Discord")}
      </button>
      <button class="dc-icon-btn" onClick={() => setHidden(true)} aria-label={tr("Later", "Plus tard")}>
        <CloseIcon />
      </button>
    </div>
  );
}
