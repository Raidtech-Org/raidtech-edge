import { useEffect, useRef, useState } from "preact/hooks";
import { MEDIA_ID, type MediaAudioApp, type MediaLyrics, type MediaSession } from "@raidtech/protocol";
import { loadPref, savePref } from "../../hooks.ts";
import { hub } from "../../hub.ts";
import { tr } from "../../i18n.ts";
import {
  CloseIcon,
  LyricsIcon,
  MusicIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  RepeatIcon,
  ShuffleIcon,
  SlidersIcon,
  SourcesIcon,
  VolumeIcon,
} from "../../icons.tsx";
import { Slider } from "../../shell/Slider.tsx";
import { useNav } from "../../shell/nav.ts";
import { control, formatTime, HUB_HTTP, isPlaying, positionOf, select, setVolume, useAudio, useMedia, usePosition } from "./store.ts";
import "./media.css";

type Panel = "lyrics" | "mixer" | "sources";

const url = (p: string | undefined) => (p ? HUB_HTTP + p : undefined);

/** Commands answer with an error toast when the app refuses. */
function useRun() {
  const { toast } = useNav();
  return (p: Promise<unknown>) => p.catch((e: Error) => toast(e.message, "error"));
}

function AppIcon({ src, name }: { src?: string; name: string }) {
  return src ? <img class="music-app-icon" src={url(src)} alt="" /> : <span class="music-app-icon letter">{name.slice(0, 1).toUpperCase()}</span>;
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
    <div class={`music-seek${canSeek ? "" : " fixed"}${drag !== null ? " dragging" : ""}`}>
      <span class="music-time">{formatTime(shown)}</span>
      <div class="music-seek-bar" ref={bar} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)}>
        <div class="music-seek-track">
          <div class="music-seek-fill" style={{ width: `${pct}%` }} />
        </div>
        {canSeek && <div class="music-seek-thumb" style={{ left: `${pct}%` }} />}
      </div>
      <span class="music-time">{duration > 0 ? formatTime(duration) : "–:––"}</span>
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
    <div class="music-controls">
      <button
        class={`music-btn small${session.shuffle ? " on" : ""}`}
        disabled={!can.shuffle}
        aria-label={tr("Shuffle", "Lecture aléatoire")}
        onClick={() => run(control("shuffle", !session.shuffle, session.id))}
      >
        <ShuffleIcon />
      </button>
      <button class="music-btn" disabled={!can.previous} aria-label={tr("Previous", "Précédent")} onClick={() => run(control("previous", undefined, session.id))}>
        <PrevIcon />
      </button>
      <button
        class="music-btn play"
        disabled={playing ? !can.pause : !can.play}
        aria-label={playing ? tr("Pause", "Pause") : tr("Play", "Lecture")}
        onClick={() => run(control("toggle", undefined, session.id))}
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      <button class="music-btn" disabled={!can.next} aria-label={tr("Next", "Suivant")} onClick={() => run(control("next", undefined, session.id))}>
        <NextIcon />
      </button>
      <button
        class={`music-btn small${session.repeat && session.repeat !== "none" ? " on" : ""}`}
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

function VolumeRow({ app, label, onlyIcon }: { app: { key: string; volume: number; mute: boolean; name: string; icon?: string }; label: string; onlyIcon?: boolean }) {
  const run = useRun();
  return (
    <div class={`music-volume${app.mute ? " muted" : ""}`}>
      <button
        class={`music-mute${app.mute ? " on" : ""}`}
        aria-label={app.mute ? tr("Unmute", "Rétablir le son") : tr("Mute", "Couper le son")}
        onClick={() => run(setVolume(app.key, { mute: !app.mute }))}
      >
        {onlyIcon || !app.icon ? <VolumeIcon off={app.mute} level={volumeLevel(app.volume)} /> : <AppIcon src={app.icon} name={app.name} />}
        {!onlyIcon && app.icon && app.mute && (
          <span class="music-mute-badge">
            <VolumeIcon off />
          </span>
        )}
      </button>
      <Slider variant="bar" label={label} value={app.volume} min={0} max={100} format={(v) => `${Math.round(v)} %`} onChange={(v) => void run(setVolume(app.key, { volume: v, ...(app.mute && { mute: false }) }))} />
    </div>
  );
}

function Mixer() {
  const audio = useAudio();
  if (!audio) return <div class="empty">{tr("Loading…", "Chargement…")}</div>;
  const master = { key: "master", volume: audio.volume, mute: audio.mute, name: audio.device ?? tr("Volume", "Volume") };
  return (
    <div class="music-mixer">
      <VolumeRow app={master} label={audio.device ?? tr("Volume", "Volume")} onlyIcon />
      <div class="music-mixer-apps">
        {audio.apps.map((a: MediaAudioApp) => (
          <VolumeRow key={a.key} app={a} label={a.name} />
        ))}
        {audio.apps.length === 0 && <div class="empty">{tr("No app is playing sound", "Aucune application ne joue de son")}</div>}
      </div>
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
    const el = box?.querySelector<HTMLElement>(".music-lyric.active");
    if (!box || !el) return;
    box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.offsetHeight / 2, behavior: "smooth" });
  }, [active]);

  if (error) return <div class="empty">{error}</div>;
  if (!lyrics || lyrics.key !== key) return <div class="empty">{tr("Looking for the lyrics…", "Recherche des paroles…")}</div>;
  if (lyrics.instrumental && !lyrics.plain && !lines) return <div class="empty">{tr("Instrumental", "Instrumental")}</div>;
  if (!lyrics.found) return <div class="empty">{tr("No lyrics found for this track", "Pas de paroles trouvées pour ce titre")}</div>;
  if (lines) {
    return (
      <div class="music-lyrics synced" ref={list}>
        {lines.map((l, i) => (
          <button
            key={i}
            class={`music-lyric${i === active ? " active" : i < active ? " past" : ""}`}
            onClick={() => session.can.seek && control("seek", l.time, session.id).catch(() => {})}
          >
            {l.text || "♪"}
          </button>
        ))}
      </div>
    );
  }
  return <div class="music-lyrics plain">{lyrics.plain}</div>;
}

// ---------------------------------------------------------------- sources

function Sources({ onPicked }: { onPicked(): void }) {
  const run = useRun();
  const { state } = useMedia();
  if (!state || state.sessions.length === 0) return <div class="empty">{tr("No player open", "Aucun lecteur ouvert")}</div>;
  return (
    <div class="music-sources">
      <button class={`music-source-row${state.pinned ? "" : " on"}`} onClick={() => void run(select(null)).then(onPicked)}>
        <span class="music-app-icon letter">
          <SourcesIcon />
        </span>
        <span class="music-source-text">
          <strong>{tr("Automatic", "Automatique")}</strong>
          <small>{tr("The player Windows shows", "Le lecteur affiché par Windows")}</small>
        </span>
      </button>
      {state.sessions.map((s) => (
        <button key={s.id} class={`music-source-row${state.pinned && s.id === state.current ? " on" : ""}`} onClick={() => void run(select(s.id)).then(onPicked)}>
          <AppIcon src={s.icon} name={s.app} />
          <span class="music-source-text">
            <strong>{s.app}</strong>
            <small>{s.title ? `${s.title}${s.artist ? ` · ${s.artist}` : ""}` : tr("Nothing playing", "Rien en lecture")}</small>
          </span>
          {isPlaying(s) && <span class="music-eq" aria-label={tr("Playing", "En lecture")}><i /><i /><i /></span>}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- view

const PANEL_TITLES: Record<Panel, () => string> = {
  lyrics: () => tr("Lyrics", "Paroles"),
  mixer: () => tr("Volume mixer", "Mélangeur de volume"),
  sources: () => tr("Players", "Lecteurs"),
};

export function MusicView() {
  const { state, session } = useMedia();
  const audio = useAudio();
  // The open panel is remembered only where it sits beside the player (wide slots); on smaller
  // ones it covers the player, so the view always opens on the player.
  const wide = () => {
    const app = document.getElementById("app");
    return !!app && app.clientWidth >= 1600 && app.clientWidth > app.clientHeight;
  };
  const [panel, setPanelState] = useState<Panel | null>(() => (wide() ? loadPref<Panel | null>("music.panel", null) : null));
  const setPanel = (p: Panel | null) => {
    setPanelState(p);
    if (wide()) savePref("music.panel", p);
  };
  const toggle = (p: Panel) => setPanel(panel === p ? null : p);
  const appAudio = session?.audio ? audio?.apps.find((a) => a.key === session.audio) : undefined;
  const others = (state?.sessions.length ?? 0) > 1;
  const shownPanel = panel === "lyrics" && !session ? null : panel;

  const art = url(session?.art);
  return (
    <div class="music" style={session?.color ? { "--art": session.color } : undefined}>
      {art && <div class="music-bg" style={{ backgroundImage: `url("${art}")` }} />}
      <div class={`music-inner${shownPanel ? " with-panel" : ""}`}>
        <div class="music-art">
          {art ? (
            <img src={art} alt="" />
          ) : (
            <div class="music-art-empty">{session?.icon ? <img class="music-art-app" src={url(session.icon)} alt="" /> : <MusicIcon />}</div>
          )}
        </div>

        <div class="music-main">
          {session ? (
            <>
              <button class={`music-source${others ? " more" : ""}`} onClick={() => toggle("sources")}>
                <AppIcon src={session.icon} name={session.app} />
                <span>{session.app}</span>
                {others && <span class="music-source-count">{state!.sessions.length}</span>}
              </button>
              <div class="music-title">{session.title || tr("Unknown title", "Titre inconnu")}</div>
              <div class="music-artist">{[session.artist, session.album].filter(Boolean).join(" · ") || " "}</div>
              <SeekBar session={session} />
              <Controls session={session} />
            </>
          ) : (
            <div class="music-nothing">
              <strong>{tr("Nothing is playing", "Rien en lecture")}</strong>
              <span>{tr("Play music on your PC: Spotify, YouTube Music, a browser tab…", "Lance de la musique sur ton PC : Spotify, YouTube Music, un onglet du navigateur…")}</span>
            </div>
          )}

          <div class="music-bottom">
            {appAudio ? (
              <VolumeRow app={appAudio} label={appAudio.name} />
            ) : audio ? (
              <VolumeRow app={{ key: "master", volume: audio.volume, mute: audio.mute, name: "" }} label={audio.device ?? tr("Volume", "Volume")} onlyIcon />
            ) : (
              <span />
            )}
            <div class="music-tabs">
              <button class={`music-tab${shownPanel === "lyrics" ? " on" : ""}`} disabled={!session} aria-label={PANEL_TITLES.lyrics()} onClick={() => toggle("lyrics")}>
                <LyricsIcon />
              </button>
              <button class={`music-tab${shownPanel === "mixer" ? " on" : ""}`} aria-label={PANEL_TITLES.mixer()} onClick={() => toggle("mixer")}>
                <SlidersIcon />
              </button>
              <button class={`music-tab${shownPanel === "sources" ? " on" : ""}`} aria-label={PANEL_TITLES.sources()} onClick={() => toggle("sources")}>
                <SourcesIcon />
              </button>
            </div>
          </div>
        </div>

        {shownPanel && (
          <aside class="music-panel">
            <div class="music-panel-head">
              <strong>{PANEL_TITLES[shownPanel]()}</strong>
              <button class="music-panel-close" aria-label={tr("Close", "Fermer")} onClick={() => setPanel(null)}>
                <CloseIcon />
              </button>
            </div>
            <div class="music-panel-body">
              {shownPanel === "lyrics" && session && <Lyrics session={session} />}
              {shownPanel === "mixer" && <Mixer />}
              {shownPanel === "sources" && <Sources onPicked={() => setPanel(null)} />}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

/** Small player for the home screen: artwork, title, play/pause and next. Tapping it opens the music view. */
export function NowPlayingCard() {
  const { session } = useMedia();
  const { go } = useNav();
  const run = useRun();
  const pos = usePosition(session, 1000);
  if (!session) return null;
  const pct = session.duration > 0 ? (positionOf(session) / session.duration) * 100 : 0;
  return (
    <div class="now-playing" style={session.color ? { "--art": session.color } : undefined} onClick={() => go("music")}>
      <div class="now-playing-art">{session.art ? <img src={url(session.art)} alt="" /> : <MusicIcon />}</div>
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
