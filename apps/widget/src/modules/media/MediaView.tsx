import { useEffect, useRef, useState } from "preact/hooks";
import { MEDIA_ID, type MediaAudioApp, type MediaLyrics, type MediaPlaylists, type MediaQueue, type MediaSession, type MediaSettings, type MediaSettingsState, type YtmVolumePlugin } from "@raidtech/protocol";
import { loadPref, savePref } from "../../hooks.ts";
import { hub } from "../../hub.ts";
import { tr } from "../../i18n.ts";
import {
  CloseIcon,
  GearIcon,
  LyricsIcon,
  MediaIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  QueueIcon,
  RepeatIcon,
  ShuffleIcon,
  SlidersIcon,
  SourcesIcon,
  VolumeIcon,
} from "../../icons.tsx";
import { Slider } from "../../shell/Slider.tsx";
import { useNav } from "../../shell/nav.ts";
import {
  connectPlayer,
  control,
  formatTime,
  getPlaylists,
  getQueue,
  HUB_HTTP,
  isPlaying,
  mediaSettings,
  playPlaylist,
  playQueueItem,
  positionOf,
  removeQueueItem,
  select,
  setAppVolume,
  setVolume,
  useAudio,
  useMedia,
  usePosition,
} from "./store.ts";
import "./media.css";

type Panel = "lyrics" | "mixer" | "sources" | "link" | "queue" | "settings";

const url = (p: string | undefined) => (p ? HUB_HTTP + p : undefined);

/** Commands answer with an error toast when the app refuses. */
function useRun() {
  const { toast } = useNav();
  return (p: Promise<unknown>) => p.catch((e: Error) => toast(e.message, "error"));
}

function AppIcon({ src, name }: { src?: string; name: string }) {
  return src ? <img class="media-app-icon" src={url(src)} alt="" /> : <span class="media-app-icon letter">{name.slice(0, 1).toUpperCase()}</span>;
}

// ---------------------------------------------------------------- seek bar

function SeekBar({ session }: { session: MediaSession }) {
  const run = useRun();
  const live = usePosition(session);
  const [drag, setDrag] = useState<number | null>(null);
  /** After a seek, show the target until the app reports its new position. */
  const [held, setHeld] = useState<{ value: number; at: number } | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const { duration } = session;
  const canSeek = session.can.seek && duration > 0;

  const now = Date.now();
  let shown = live;
  if (drag !== null) shown = drag;
  else if (held && now - held.at < 2500) {
    const expected = held.value + (isPlaying(session) ? now - held.at : 0);
    if (Math.abs(live - expected) > 1500) shown = expected;
  }
  const pct = duration > 0 ? Math.min(100, (shown / duration) * 100) : 0;

  const at = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * duration;
  };

  const down = (e: PointerEvent) => {
    if (!canSeek) return;
    bar.current!.setPointerCapture(e.pointerId);
    setDrag(at(e.clientX));
  };
  const move = (e: PointerEvent) => drag !== null && setDrag(at(e.clientX));
  const up = (e: PointerEvent) => {
    if (drag === null) return;
    const v = at(e.clientX);
    setDrag(null);
    setHeld({ value: v, at: Date.now() });
    void run(control("seek", Math.round(v), session.id));
  };

  return (
    <div class={`media-seek${canSeek ? "" : " fixed"}${drag !== null ? " dragging" : ""}`}>
      <span class="media-time">{formatTime(shown)}</span>
      <div class="media-seek-bar" ref={bar} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)}>
        <div class="media-seek-track">
          <div class="media-seek-fill" style={{ width: `${pct}%` }} />
        </div>
        {canSeek && <div class="media-seek-thumb" style={{ left: `${pct}%` }} />}
      </div>
      <span class="media-time">{duration > 0 ? formatTime(duration) : "–:––"}</span>
    </div>
  );
}

// ---------------------------------------------------------------- controls

function Controls({ session }: { session: MediaSession }) {
  const run = useRun();
  const playing = isPlaying(session);
  const { can } = session;
  const nextRepeat = session.repeat === "none" || !session.repeat ? "list" : session.repeat === "list" ? "track" : "none";
  return (
    <div class="media-controls">
      <button
        class={`media-btn small${session.shuffle ? " on" : ""}`}
        disabled={!can.shuffle}
        aria-label={tr("Shuffle", "Lecture aléatoire")}
        onClick={() => run(control("shuffle", !session.shuffle, session.id))}
      >
        <ShuffleIcon />
      </button>
      <button class="media-btn" disabled={!can.previous} aria-label={tr("Previous", "Précédent")} onClick={() => run(control("previous", undefined, session.id))}>
        <PrevIcon />
      </button>
      <button
        class="media-btn play"
        disabled={playing ? !can.pause : !can.play}
        aria-label={playing ? tr("Pause", "Pause") : tr("Play", "Lecture")}
        onClick={() => run(control("toggle", undefined, session.id))}
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      <button class="media-btn" disabled={!can.next} aria-label={tr("Next", "Suivant")} onClick={() => run(control("next", undefined, session.id))}>
        <NextIcon />
      </button>
      <button
        class={`media-btn small${session.repeat && session.repeat !== "none" ? " on" : ""}`}
        disabled={!can.repeat}
        aria-label={tr("Repeat", "Répéter")}
        onClick={() => run(control("repeat", nextRepeat, session.id))}
      >
        <RepeatIcon one={session.repeat === "track"} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- volume

const volumeLevel = (v: number) => (v === 0 ? 0 : v < 50 ? 1 : 2);

interface Level {
  volume: number;
  mute: boolean;
}

/** A volume bar with its mute button; `set` changes the volume of whatever it controls. */
function VolumeRow({ level, label, icon, name, set }: { level: Level; label: string; icon?: string; name?: string; set(change: Partial<Level>): Promise<unknown> }) {
  const run = useRun();
  return (
    <div class={`media-volume${level.mute ? " muted" : ""}`}>
      <button class={`media-mute${level.mute ? " on" : ""}`} aria-label={level.mute ? tr("Unmute", "Rétablir le son") : tr("Mute", "Couper le son")} onClick={() => run(set({ mute: !level.mute }))}>
        {name === undefined ? <VolumeIcon off={level.mute} level={volumeLevel(level.volume)} /> : <AppIcon src={icon} name={name} />}
        {name !== undefined && level.mute && (
          <span class="media-mute-badge">
            <VolumeIcon off />
          </span>
        )}
      </button>
      <Slider variant="bar" label={label} value={level.volume} min={0} max={100} format={(v) => `${Math.round(v)} %`} onChange={(v) => void run(set({ volume: v, ...(level.mute && { mute: false }) }))} />
    </div>
  );
}

const mixerRow = (key: string) => (change: Partial<Level>) => setVolume(key, change);

/**
 * Vertical volume fader: touch anywhere on it and slide up / down. Keeps its own value while
 * dragging and sends at most a few changes per second, then the final one.
 */
function Fader({ level, label, set }: { level: Level; label: string; set(change: Partial<Level>): Promise<unknown> }) {
  const run = useRun();
  const track = useRef<HTMLDivElement>(null);
  const [local, setLocal] = useState<number | null>(null);
  /** Touching it: nothing is sent before it moves or is released, so a sideways swipe only scrolls the mixer. */
  const touch = useRef<{ x: number; y: number; moving: boolean } | null>(null);
  const timers = useRef<{ last: number; trailing?: number; release?: number }>({ last: 0 });
  useEffect(() => () => void (clearTimeout(timers.current.trailing), clearTimeout(timers.current.release)), []);

  const send = (v: number, final: boolean) => {
    const t = timers.current;
    clearTimeout(t.trailing);
    const wait = 120 - (Date.now() - t.last);
    if (final || wait <= 0) {
      t.last = Date.now();
      void run(set({ volume: v, ...(level.mute && { mute: false }) }));
    } else t.trailing = window.setTimeout(() => send(v, true), wait);
  };
  const at = (y: number) => {
    const r = track.current!.getBoundingClientRect();
    return Math.round(Math.max(0, Math.min(1, (r.bottom - y) / r.height)) * 100);
  };
  const shown = local ?? level.volume;
  return (
    <div
      class={`media-fader${level.mute ? " muted" : ""}${local !== null ? " dragging" : ""}`}
      ref={track}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={shown}
      onPointerDown={(e) => {
        track.current!.setPointerCapture(e.pointerId);
        clearTimeout(timers.current.release);
        touch.current = { x: e.clientX, y: e.clientY, moving: false };
      }}
      onPointerMove={(e) => {
        const t = touch.current;
        if (!t) return;
        if (!t.moving) {
          const dx = Math.abs(e.clientX - t.x);
          const dy = Math.abs(e.clientY - t.y);
          // Starts only on a clear move up or down.
          if (dy < 8 || dy <= dx) return;
          t.moving = true;
        }
        const v = at(e.clientY);
        setLocal(v);
        send(v, false);
      }}
      onPointerUp={(e) => {
        const t = touch.current;
        touch.current = null;
        // A tap sets the value where it lands; a sideways swipe sets nothing.
        if (!t || (!t.moving && (Math.abs(e.clientX - t.x) > 10 || Math.abs(e.clientY - t.y) > 10))) return;
        const v = at(e.clientY);
        setLocal(v);
        send(v, true);
        // Keep showing our value until the hub echoes it back.
        timers.current.release = window.setTimeout(() => setLocal(null), 800);
      }}
      onPointerCancel={() => {
        // The browser took the gesture (sideways scroll): back to the real value.
        touch.current = null;
        clearTimeout(timers.current.trailing);
        setLocal(null);
      }}
    >
      <div class="media-fader-fill" style={{ height: `${shown}%` }} />
      <span class="media-fader-value">{shown}</span>
    </div>
  );
}

/** One column of the mixer: value on the fader, mute button with the app's icon, name. */
function Strip({ level, name, icon, master, current, set }: { level: Level; name: string; icon?: string; master?: boolean; current?: boolean; set(change: Partial<Level>): Promise<unknown> }) {
  const run = useRun();
  return (
    <div class={`media-strip${master ? " master" : ""}${current ? " current" : ""}`}>
      <Fader level={level} label={name} set={set} />
      <button class={`media-strip-mute${level.mute ? " on" : ""}`} aria-label={level.mute ? tr(`Unmute ${name}`, `Rétablir le son de ${name}`) : tr(`Mute ${name}`, `Couper le son de ${name}`)} onClick={() => run(set({ mute: !level.mute }))}>
        {master || !icon ? <VolumeIcon off={level.mute} level={volumeLevel(level.volume)} /> : <AppIcon src={icon} name={name} />}
        {!master && icon && level.mute && (
          <span class="media-mute-badge">
            <VolumeIcon off />
          </span>
        )}
      </button>
      <span class="media-strip-name">{name}</span>
    </div>
  );
}

/** Volume mixer over the whole module: one fader per app, side by side along the screen. */
function MixerBoard({ current, onClose }: { current?: string; onClose(): void }) {
  const audio = useAudio();
  return (
    <div class="media-board">
      <div class="media-panel-head">
        <strong>{PANEL_TITLES.mixer()}</strong>
        <button class="media-panel-close" aria-label={tr("Close", "Fermer")} onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      {!audio ? (
        <div class="empty">{tr("Loading…", "Chargement…")}</div>
      ) : (
        <div class="media-board-strips">
          <Strip level={audio} name={audio.device ?? tr("Volume", "Volume")} master set={mixerRow("master")} />
          <span class="media-board-sep" />
          {audio.apps.map((a: MediaAudioApp) => (
            <Strip key={a.key} level={a} name={a.name} icon={a.icon} current={a.key === current} set={mixerRow(a.key)} />
          ))}
          {audio.apps.length === 0 && <div class="empty">{tr("No app is playing sound", "Aucune application ne joue de son")}</div>}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- lyrics

function Lyrics({ session }: { session: MediaSession }) {
  const [lyrics, setLyrics] = useState<MediaLyrics | null>(null);
  const [error, setError] = useState("");
  const key = `${session.artist}|${session.title}`;
  const pos = usePosition(session, 200);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLyrics(null);
    setError("");
    if (!session.title) return;
    let alive = true;
    hub.request<MediaLyrics>(MEDIA_ID, "lyrics", { session: session.id }, 15_000).then(
      (l) => alive && setLyrics(l),
      (e: Error) => alive && setError(e.message),
    );
    return () => void (alive = false);
  }, [key]);

  // A little ahead: the line lights up as it is sung.
  const lines = lyrics?.key === key ? lyrics.synced : undefined;
  let active = -1;
  if (lines) for (let i = 0; i < lines.length && lines[i]!.time <= pos + 300; i++) active = i;

  useEffect(() => {
    const box = list.current;
    const el = box?.querySelector<HTMLElement>(".media-lyric.active");
    if (!box || !el) return;
    box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.offsetHeight / 2, behavior: "smooth" });
  }, [active]);

  if (error) return <div class="empty">{error}</div>;
  if (!lyrics || lyrics.key !== key) return <div class="empty">{tr("Looking for the lyrics…", "Recherche des paroles…")}</div>;
  if (lyrics.instrumental && !lyrics.plain && !lines) return <div class="empty">{tr("Instrumental", "Instrumental")}</div>;
  if (!lyrics.found) return <div class="empty">{tr("No lyrics found for this track", "Pas de paroles trouvées pour ce titre")}</div>;
  if (lines) {
    return (
      <div class="media-lyrics synced" ref={list}>
        {lines.map((l, i) => (
          <button
            key={i}
            class={`media-lyric${i === active ? " active" : i < active ? " past" : ""}`}
            onClick={() => session.can.seek && control("seek", l.time, session.id).catch(() => {})}
          >
            {l.text || "♪"}
          </button>
        ))}
      </div>
    );
  }
  return <div class="media-lyrics plain">{lyrics.plain}</div>;
}

// ---------------------------------------------------------------- sources

function Sources({ onPicked }: { onPicked(): void }) {
  const run = useRun();
  const { state } = useMedia();
  if (!state || state.sessions.length === 0) return <div class="empty">{tr("No player open", "Aucun lecteur ouvert")}</div>;
  return (
    <div class="media-sources">
      <button class={`media-source-row${state.pinned ? "" : " on"}`} onClick={() => void run(select(null)).then(onPicked)}>
        <span class="media-app-icon letter">
          <SourcesIcon />
        </span>
        <span class="media-source-text">
          <strong>{tr("Automatic", "Automatique")}</strong>
          <small>{tr("The player Windows shows", "Le lecteur affiché par Windows")}</small>
        </span>
      </button>
      {state.sessions.map((s) => (
        <button key={s.id} class={`media-source-row${state.pinned && s.id === state.current ? " on" : ""}`} onClick={() => void run(select(s.id)).then(onPicked)}>
          <AppIcon src={s.icon} name={s.app} />
          <span class="media-source-text">
            <strong>{s.app}</strong>
            <small>{s.title ? `${s.title}${s.artist ? ` · ${s.artist}` : ""}` : tr("Nothing playing", "Rien en lecture")}</small>
          </span>
          {isPlaying(s) && <span class="media-eq" aria-label={tr("Playing", "En lecture")}><i /><i /><i /></span>}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- queue and playlists

function Thumb({ src }: { src?: string }) {
  return src ? <img class="media-q-art" src={url(src)} alt="" loading="lazy" /> : <span class="media-q-art empty" />;
}

/** What comes next in the linked player, and Spotify's playlists. */
function QueuePanel({ session, onLink }: { session: MediaSession; onLink(): void }) {
  const run = useRun();
  const { toast } = useNav();
  const spotify = session.link?.app === "spotify";
  const ready = session.link?.status === "ready";
  const [tab, setTab] = useState<"queue" | "playlists">("queue");
  const [queue, setQueue] = useState<MediaQueue | null>(null);
  const [lists, setLists] = useState<MediaPlaylists | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const trackKey = `${session.id}|${session.title}|${session.artist}`;

  // Asked again when the track changes: the queue moves with it.
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    setError("");
    const job = tab === "queue" ? getQueue(session.id).then((q) => alive && setQueue(q)) : getPlaylists(session.id).then((l) => alive && setLists(l));
    job.catch((e: Error) => alive && setError(e.message));
    return () => void (alive = false);
  }, [tab, ready, tab === "queue" ? trackKey : session.id]);

  // The track playing now is shown near the top.
  useEffect(() => {
    const box = list.current;
    const el = box?.querySelector<HTMLElement>(".media-q-row.current");
    if (box && el) box.scrollTop = Math.max(0, el.offsetTop - box.offsetTop - 8);
  }, [queue]);

  if (!ready) {
    return (
      <div class="media-link-panel">
        <p>{tr(`Link ${session.app} to see what comes next.`, `Relie ${session.app} pour voir la suite.`)}</p>
        <button class="media-link-btn" onClick={onLink}>
          {tr("How to link it", "Comment le relier")}
        </button>
      </div>
    );
  }

  const act = (p: Promise<MediaQueue>) => {
    setBusy(true);
    void run(p.then(setQueue)).finally(() => setBusy(false));
  };

  return (
    <div class="media-queue">
      {spotify && (
        <div class="media-q-tabs">
          <button class={tab === "queue" ? "on" : ""} onClick={() => setTab("queue")}>
            {tr("Up next", "À suivre")}
          </button>
          <button class={tab === "playlists" ? "on" : ""} onClick={() => setTab("playlists")}>
            {tr("Playlists", "Playlists")}
          </button>
        </div>
      )}
      {error ? (
        <div class="empty">{error}</div>
      ) : tab === "queue" ? (
        !queue || queue.session !== session.id ? (
          <div class="empty">{tr("Loading…", "Chargement…")}</div>
        ) : queue.items.length === 0 ? (
          <div class="empty">{tr("The queue is empty", "La file d'attente est vide")}</div>
        ) : (
          <div class={`media-q-list${busy ? " busy" : ""}`} ref={list}>
            {queue.items.map((it, i) => (
              <div
                key={`${i}-${it.id}`}
                class={`media-q-row${it.current ? " current" : ""}${queue.canPlay && !it.current ? " tap" : ""}`}
                onClick={() => queue.canPlay && !it.current && !busy && act(playQueueItem(session.id, i, it.id))}
              >
                <Thumb src={it.art} />
                <span class="media-source-text">
                  <strong>{it.title}</strong>
                  <small>{it.artist}</small>
                </span>
                {it.current && isPlaying(session) ? (
                  <span class="media-eq" aria-label={tr("Playing", "En lecture")}>
                    <i />
                    <i />
                    <i />
                  </span>
                ) : (
                  <span class="media-q-time">{it.duration > 0 ? formatTime(it.duration) : ""}</span>
                )}
                {queue.canRemove && !it.current && (
                  <button
                    class="media-q-remove"
                    aria-label={tr("Remove from the queue", "Retirer de la file")}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!busy) act(removeQueueItem(session.id, i, it.id));
                    }}
                  >
                    <CloseIcon />
                  </button>
                )}
              </div>
            ))}
            {!queue.canPlay && <p class="media-q-note">{tr("Spotify shows its queue but does not let other apps change it.", "Spotify montre sa file d'attente mais ne laisse pas d'autres apps la modifier.")}</p>}
          </div>
        )
      ) : !lists ? (
        <div class="empty">{tr("Loading…", "Chargement…")}</div>
      ) : lists.items.length === 0 ? (
        <div class="empty">{tr("No playlists", "Aucune playlist")}</div>
      ) : (
        <div class="media-q-list">
          {lists.items.map((p) => (
            <div
              key={p.id}
              class="media-q-row tap"
              onClick={() =>
                void run(playPlaylist(session.id, p.id)).then((r) => r !== undefined && toast(tr(`Playing ${p.name}`, `Lecture de ${p.name}`)))
              }
            >
              <Thumb src={p.art} />
              <span class="media-source-text">
                <strong>{p.name}</strong>
                <small>{[p.owner, tr(`${p.tracks} tracks`, `${p.tracks} titres`)].filter(Boolean).join(" · ")}</small>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- player link

const GUIDE = "github.com/raidoudou/raidtech-edge/blob/main/docs/PLAYERS.md";

/** YouTube Music's volume plugins that break the Edge's volume: what they do, and to turn them off. */
function VolumePluginsWarning({ plugins }: { plugins: YtmVolumePlugin[] }) {
  const precise = plugins.includes("precise-volume");
  const expo = plugins.includes("exponential-volume");
  const names = [precise && tr("“Precise Volume”", "« Volume précis »"), expo && tr("“Exponential Volume”", "« Volume exponentiel »")].filter(Boolean).join(tr(" and ", " et "));
  return (
    <div class="media-settings-note">
      <strong>{tr(`Turn off ${names} in YouTube Music`, `Désactive ${names} dans YouTube Music`)}</strong>
      {precise && (
        <p>
          {tr(
            "“Precise Volume” does not know YouTube Music's volume curve: after the volume is set from the Edge, its mouse wheel and arrow keys start again from another number (bar at 65, one notch down: 33).",
            "« Volume précis » ne connaît pas la courbe de volume de YouTube Music : après un réglage depuis l'Edge, sa molette et ses flèches repartent d'un autre chiffre (barre à 65, un cran vers le bas : 33).",
          )}
        </p>
      )}
      {expo && (
        <p>
          {tr(
            "“Exponential Volume” adds a second curve on top of YouTube Music's own: the sound no longer matches the number (65 % sounds like 4 %).",
            "« Volume exponentiel » ajoute une seconde courbe à celle de YouTube Music : le son ne suit plus le chiffre (65 % sonne comme 4 %).",
          )}
        </p>
      )}
      <p>
        {tr(
          "The Edge cannot work around them. In YouTube Music: Plugins menu, untick them, then restart YouTube Music.",
          "L'Edge ne peut pas les contourner. Dans YouTube Music : menu Plugins, décoche-les, puis redémarre YouTube Music.",
        )}
      </p>
    </div>
  );
}

/** What to do so the volume bar controls the player itself (YouTube Music, Spotify). */
function LinkPanel({ session }: { session: MediaSession }) {
  const run = useRun();
  const { toast } = useNav();
  const link = session.link!;
  const ytm = link.app === "ytm";
  const connect = () =>
    void run(connectPlayer(session.id)).then(() =>
      toast(ytm ? tr("Allow the Edge in YouTube Music", "Autorise l'Edge dans YouTube Music") : tr("Sign in to Spotify in your PC's browser", "Connecte-toi à Spotify dans le navigateur du PC")),
    );
  let text: string;
  let action: string | undefined;
  switch (link.status) {
    case "ready":
      text = tr(`Linked: the volume bar controls ${session.app}'s own volume.`, `Relié : la barre de volume règle le volume de ${session.app} lui-même.`);
      break;
    case "off":
      text = tr(
        "In YouTube Music, open Plugins and turn on “API Server”. The volume bar will then control YouTube Music's own volume.",
        "Dans YouTube Music, ouvre Plugins et active « API Server ». La barre de volume réglera alors le volume de YouTube Music lui-même.",
      );
      break;
    case "unconfigured":
      text = tr(
        `Spotify needs a free developer app, made once in a minute. On the PC, right-click the Raidtech Edge Hub icon, then “Spotify settings…”. Steps: ${GUIDE}`,
        `Spotify demande une app développeur gratuite, à créer une fois en une minute. Sur le PC, clic droit sur l'icône de Raidtech Edge Hub, puis « Configurer Spotify… ». Étapes : ${GUIDE}`,
      );
      break;
    case "connecting":
      text = ytm
        ? tr("Answer in YouTube Music: allow “raidtech-edge-hub”.", "Réponds dans YouTube Music : autorise « raidtech-edge-hub ».")
        : tr("Finish signing in to Spotify in your PC's browser.", "Termine la connexion à Spotify dans le navigateur du PC.");
      break;
    case "unauthorized":
      text = ytm
        ? tr("Tap Link, then allow the Edge in YouTube Music, on the PC.", "Touche Relier, puis autorise l'Edge dans YouTube Music, sur le PC.")
        : tr("Tap Link: Spotify's sign-in opens in your PC's browser.", "Touche Relier : la connexion à Spotify s'ouvre dans le navigateur du PC.");
      action = tr("Link", "Relier");
      break;
    default:
      text = link.message ?? tr("Something went wrong", "Un problème est survenu");
      action = tr("Try again", "Réessayer");
  }
  return (
    <div class="media-link-panel">
      <div class="media-link-app">
        <AppIcon src={session.icon} name={session.app} />
        <strong>{session.app}</strong>
        <span class={`media-link-dot ${link.status}`} />
      </div>
      {link.message && link.status !== "error" && <p class="media-link-msg">{link.message}</p>}
      <p>{text}</p>
      {link.plugins?.length ? <VolumePluginsWarning plugins={link.plugins} /> : null}
      {action && (
        <button class="media-link-btn" onClick={connect}>
          {action}
        </button>
      )}
    </div>
  );
}

/** Under the player: the player's own volume once linked, else the PC's volume. */
function PlayerVolume({ session, onLink }: { session: MediaSession | undefined; onLink(): void }) {
  const audio = useAudio();
  const warn = !!session?.link && (session.link.status !== "ready" || !!session.link.message || !!session.link.plugins?.length);
  if (session?.appVolume) {
    const id = session.id;
    const row = <VolumeRow level={session.appVolume} label={session.app} icon={session.icon} name={session.app} set={(c) => setAppVolume(id, c)} />;
    if (!warn) return row;
    return (
      <div class="media-volume-wrap">
        <button class="media-link-chip" onClick={onLink} aria-label={session.link!.message ?? session.app}>
          <AppIcon src={session.icon} name={session.app} />
          <span class="media-link-dot" />
        </button>
        {row}
      </div>
    );
  }
  return (
    <div class="media-volume-wrap">
      {warn && (
        <button class={`media-link-chip ${session!.link!.status}`} onClick={onLink} aria-label={tr(`Link ${session.app}`, `Relier ${session.app}`)}>
          <AppIcon src={session.icon} name={session.app} />
          <span class="media-link-dot" />
        </button>
      )}
      {audio ? <VolumeRow level={audio} label={audio.device ?? tr("Volume", "Volume")} set={mixerRow("master")} /> : <span />}
    </div>
  );
}

// ---------------------------------------------------------------- settings

type CompatKey = keyof MediaSettings;

/** How the hub reads YouTube Music's volume: compatibility with its volume plugins. */
function SettingsPanel({ session }: { session: MediaSession | undefined }) {
  const run = useRun();
  const [s, setS] = useState<MediaSettingsState | undefined>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    mediaSettings().then(setS, () => setFailed(true));
  }, []);
  if (failed) return <div class="empty">{tr("Update Raidtech Edge Hub on the PC to change these settings.", "Mets à jour Raidtech Edge Hub sur le PC pour changer ces réglages.")}</div>;
  if (!s) return <div class="empty">{tr("Loading…", "Chargement…")}</div>;

  // What "follow YouTube Music" gives: the plugin's switch; the curve as measured, assumed on until then.
  const auto = (key: CompatKey) => s.detected[key] ?? (key === "ytmExponentialVolume" ? true : undefined);
  // Turning a switch back to what YouTube Music has returns to "follow YouTube Music".
  const flip = (key: CompatKey) => {
    const next = !s.effective[key];
    run(mediaSettings({ [key]: auto(key) === next ? null : next }).then(setS));
  };
  const statusOf = (key: CompatKey): string => {
    const inApp = s.detected[key];
    const followed = s.settings[key] === null;
    if (key === "ytmExponentialVolume") {
      if (inApp === undefined)
        return followed
          ? tr("Not measured yet, assumed on: it is measured when you set the volume from the Edge.", "Pas encore mesurée, supposée active : elle se mesure quand tu règles le volume depuis l'Edge.")
          : tr("Set here (not measured yet).", "Réglé ici (pas encore mesurée).");
      if (followed) return inApp ? tr("Measured: on for your account.", "Mesurée : active sur ton compte.") : tr("Measured: off for your account.", "Mesurée : inactive sur ton compte.");
      return inApp ? tr("Set here: measured on for your account.", "Réglé ici : mesurée active sur ton compte.") : tr("Set here: measured off for your account.", "Réglé ici : mesurée inactive sur ton compte.");
    }
    if (inApp === undefined) return tr("YouTube Music's settings were not found on the PC.", "Réglages de YouTube Music introuvables sur le PC.");
    if (followed) return inApp ? tr("On in YouTube Music: followed.", "Activé dans YouTube Music : suivi.") : tr("Off in YouTube Music: followed.", "Désactivé dans YouTube Music : suivi.");
    return inApp ? tr("Set here: YouTube Music has it on.", "Réglé ici : YouTube Music l'a activé.") : tr("Set here: YouTube Music has it off.", "Réglé ici : YouTube Music l'a désactivé.");
  };
  const row = (key: CompatKey, label: string, what: string) => {
    const status = statusOf(key);
    const on = s.effective[key];
    return (
      <button class="media-switch-row" role="switch" aria-checked={on} onClick={() => flip(key)}>
        <span class="media-switch-text">
          <strong>{label}</strong>
          <small>{what}</small>
          <small class={s.settings[key] === null ? "" : "forced"}>{status}</small>
        </span>
        <span class={`media-switch${on ? " on" : ""}`} />
      </button>
    );
  };
  const ytmVolume = session?.link?.app === "ytm" ? session.appVolume : undefined;
  return (
    <div class="media-settings">
      <h3>YouTube Music</h3>
      {row(
        "ytmPreciseVolume",
        tr("“Precise volume” plugin", "Plugin « Volume précis »"),
        tr("Reads the exact number of YouTube Music's volume bar.", "Lit le chiffre exact de la barre de volume de YouTube Music."),
      )}
      {row(
        "ytmExponentialVolume",
        tr("YouTube Music's exponential volume", "Volume exponentiel de YouTube Music"),
        tr(
          "YouTube Music sets the sound on a curve (bar at 65 → player at 34) and reports the player's number: the Edge turns it back into the bar's. A YouTube Music feature, not the “Exponential volume” plugin.",
          "YouTube Music règle le son sur une courbe (barre à 65 → lecteur à 34) et donne le chiffre du lecteur : l'Edge le remet au chiffre de la barre. C'est YouTube Music lui-même, pas le plugin « Volume exponentiel ».",
        ),
      )}
      {session?.link?.app === "ytm" && session.link.plugins?.length ? <VolumePluginsWarning plugins={session.link.plugins} /> : null}
      {ytmVolume && (
        <p class="media-settings-now">
          {tr("Volume read now:", "Volume lu maintenant :")} <strong>{ytmVolume.mute ? tr("muted", "coupé") : `${Math.round(ytmVolume.volume)} %`}</strong>
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- view

const PANEL_TITLES: Record<Panel, () => string> = {
  lyrics: () => tr("Lyrics", "Paroles"),
  mixer: () => tr("Volume mixer", "Mélangeur de volume"),
  sources: () => tr("Players", "Lecteurs"),
  link: () => tr("Player volume", "Volume du lecteur"),
  queue: () => tr("Queue", "File d'attente"),
  settings: () => tr("Settings", "Paramètres"),
};

export function MediaView() {
  const { state, session } = useMedia();
  // The open panel is remembered only where it sits beside the player (wide slots); on smaller
  // ones it covers the player, so the view always opens on the player.
  const wide = () => {
    const app = document.getElementById("app");
    return !!app && app.clientWidth >= 1600 && app.clientWidth > app.clientHeight;
  };
  const [panel, setPanelState] = useState<Panel | null>(() => (wide() ? loadPref<Panel | null>("media.panel", null) : null));
  const setPanel = (p: Panel | null) => {
    setPanelState(p);
    if (wide()) savePref("media.panel", p);
  };
  const toggle = (p: Panel) => setPanel(panel === p ? null : p);
  const others = (state?.sessions.length ?? 0) > 1;
  const shownPanel = (panel === "lyrics" && !session) || ((panel === "link" || panel === "queue") && !session?.link) ? null : panel;
  // The mixer covers the whole module; the other panels sit beside the player.
  const sidePanel = shownPanel === "mixer" ? null : shownPanel;

  const art = url(session?.art);
  return (
    <div class="media" style={session?.color ? { "--art": session.color } : undefined}>
      {art && <div class="media-bg" style={{ backgroundImage: `url("${art}")` }} />}
      <div
        class={`media-inner${sidePanel ? " with-panel" : ""}`}
        onClick={(e) => {
          // Beside the player's panel (wide slots): a tap on anything that is not a control closes it.
          if (sidePanel && !(e.target as Element).closest(".media-panel, button, input, label, [role=slider], .media-seek-bar")) setPanel(null);
        }}
      >
        <div class="media-art">
          {art ? (
            <img src={art} alt="" />
          ) : (
            <div class="media-art-empty">{session?.icon ? <img class="media-art-app" src={url(session.icon)} alt="" /> : <MediaIcon />}</div>
          )}
        </div>

        <div class="media-main">
          {session ? (
            <>
              <button class={`media-source${others ? " more" : ""}`} onClick={() => toggle("sources")}>
                <AppIcon src={session.icon} name={session.app} />
                <span>{session.app}</span>
                {others && <span class="media-source-count">{state!.sessions.length}</span>}
              </button>
              <div class="media-title">{session.title || tr("Unknown title", "Titre inconnu")}</div>
              <div class="media-artist">{[session.artist, session.album].filter(Boolean).join(" · ") || " "}</div>
              <SeekBar session={session} />
              <Controls session={session} />
            </>
          ) : (
            <div class="media-nothing">
              <strong>{tr("Nothing is playing", "Rien en lecture")}</strong>
              <span>{tr("Play something on your PC: music, a video, a browser tab…", "Lance quelque chose sur ton PC : de la musique, une vidéo, un onglet du navigateur…")}</span>
            </div>
          )}

          <div class="media-bottom">
            <PlayerVolume session={session} onLink={() => toggle("link")} />
            <div class="media-tabs">
              <button class={`media-tab${shownPanel === "lyrics" ? " on" : ""}`} disabled={!session} aria-label={PANEL_TITLES.lyrics()} onClick={() => toggle("lyrics")}>
                <LyricsIcon />
              </button>
              {session?.link && (
                <button class={`media-tab${shownPanel === "queue" ? " on" : ""}`} aria-label={PANEL_TITLES.queue()} onClick={() => toggle("queue")}>
                  <QueueIcon />
                </button>
              )}
              <button class={`media-tab${shownPanel === "mixer" ? " on" : ""}`} aria-label={PANEL_TITLES.mixer()} onClick={() => toggle("mixer")}>
                <SlidersIcon />
              </button>
              <button class={`media-tab${shownPanel === "sources" ? " on" : ""}`} aria-label={PANEL_TITLES.sources()} onClick={() => toggle("sources")}>
                <SourcesIcon />
              </button>
            </div>
          </div>
        </div>

        {sidePanel && <div class="media-scrim" onClick={() => setPanel(null)} />}
        {sidePanel && (
          <aside class="media-panel">
            <div class="media-panel-head">
              <strong>{PANEL_TITLES[sidePanel]()}</strong>
              <button class="media-panel-close" aria-label={tr("Close", "Fermer")} onClick={() => setPanel(null)}>
                <CloseIcon />
              </button>
            </div>
            <div class="media-panel-body">
              {sidePanel === "lyrics" && session && <Lyrics session={session} />}
              {sidePanel === "sources" && <Sources onPicked={() => setPanel(null)} />}
              {sidePanel === "link" && session?.link && <LinkPanel session={session} />}
              {sidePanel === "queue" && session?.link && <QueuePanel session={session} onLink={() => setPanel("link")} />}
              {sidePanel === "settings" && <SettingsPanel session={session} />}
            </div>
          </aside>
        )}
      </div>
      {/* In the module's corner; a panel has its own close button there. */}
      {!shownPanel && (
        <button class="media-tab media-gear" aria-label={PANEL_TITLES.settings()} onClick={() => toggle("settings")}>
          <GearIcon />
        </button>
      )}
      {shownPanel === "mixer" && <MixerBoard current={session?.audio} onClose={() => setPanel(null)} />}
    </div>
  );
}

/** Small player for the home screen: artwork, title, play/pause and next. Tapping it opens the media view. */
export function NowPlayingCard() {
  const { session } = useMedia();
  const { go } = useNav();
  const run = useRun();
  const pos = usePosition(session, 1000);
  if (!session) return null;
  const pct = session.duration > 0 ? (positionOf(session) / session.duration) * 100 : 0;
  return (
    <div class="now-playing" style={session.color ? { "--art": session.color } : undefined} onClick={() => go("media")}>
      <div class="now-playing-art">{session.art ? <img src={url(session.art)} alt="" /> : <MediaIcon />}</div>
      <div class="now-playing-text">
        <strong>{session.title || session.app}</strong>
        <span>{session.artist || session.app}</span>
        <div class="now-playing-bar" data-pos={pos}>
          <i style={{ width: `${pct}%` }} />
        </div>
      </div>
      <button
        class="now-playing-btn"
        aria-label={isPlaying(session) ? tr("Pause", "Pause") : tr("Play", "Lecture")}
        onClick={(e) => {
          e.stopPropagation();
          void run(control("toggle", undefined, session.id));
        }}
      >
        {isPlaying(session) ? <PauseIcon /> : <PlayIcon />}
      </button>
      {session.can.next && (
        <button
          class="now-playing-btn"
          aria-label={tr("Next", "Suivant")}
          onClick={(e) => {
            e.stopPropagation();
            void run(control("next", undefined, session.id));
          }}
        >
          <NextIcon />
        </button>
      )}
    </div>
  );
}
