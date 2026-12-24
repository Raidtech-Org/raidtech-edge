// Now playing: the picture, where it is, the transport, and on the right what is usually buried in the player's menus
// (volume, audio, subtitles), one tap away. On this screen, the picture is the film itself; a tap makes it fill the Xeneon.
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { tr } from "../../apps/widget/src/i18n.ts";
import { ExpandIcon, NextIcon, PauseIcon, PlayIcon, PrevIcon, ShrinkIcon, VolumeIcon } from "../../apps/widget/src/icons.tsx";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { Slider } from "../../apps/widget/src/shell/Slider.tsx";
import { Ahead30Icon, Back10Icon, SkipIcon, StopIcon } from "./glyphs.tsx";
import { segmentAt } from "./map.ts";
import { filmRatio, isBuffering, showIn } from "./player.ts";
import { clock, command, livePosition, pic, skipLabel, useClock } from "./store.ts";
import type { JfHere, JfNow, JfPlayer, JfSettings, JfTrack } from "./types.ts";

/** The timeline: drag to look, let go to go there. Chapters are marks on it. */
function Timeline({ n, position, onSeek }: { n: JfNow; position: number; onSeek(v: number): void }) {
  const [drag, setDrag] = useState<number | null>(null);
  const release = useRef<number>();
  useEffect(() => () => clearTimeout(release.current), []);
  // Another item: a drag left over is not about it.
  useEffect(() => setDrag(null), [n.id]);
  const shown = drag ?? position;
  const pct = (v: number) => (n.duration ? Math.min(100, (v / n.duration) * 100) : 0);
  if (!n.duration) return <p class="jf-live">{tr("Live", "En direct")}</p>;
  return (
    <div class="jf-timeline">
      <span class="jf-time">{clock(shown)}</span>
      <span class="jf-rail" style={{ "--p": `${pct(shown)}%` }}>
        <i class="jf-rail-fill" />
        {n.segments.map((s) => (
          <i key={`${s.kind}${s.start}`} class="jf-rail-part" style={{ left: `${pct(s.start)}%`, width: `${pct(s.end) - pct(s.start)}%` }} />
        ))}
        {n.chapters.length > 1 && n.chapters.slice(1).map((c) => <i key={c.at} class="jf-rail-mark" style={{ left: `${pct(c.at)}%` }} />)}
        <i class="jf-rail-knob" />
        <input
          type="range"
          min={0}
          max={n.duration}
          step={1000}
          value={shown}
          disabled={!n.canSeek}
          aria-label={tr("Position", "Position")}
          aria-valuetext={clock(shown)}
          onInput={(e) => {
            clearTimeout(release.current);
            setDrag(Number(e.currentTarget.value));
          }}
          onChange={(e) => {
            const v = Number(e.currentTarget.value);
            onSeek(v);
            // Ours until the hub says the same.
            release.current = window.setTimeout(() => setDrag(null), 700);
          }}
        />
      </span>
      <span class="jf-time end">-{clock(n.duration - shown)}</span>
    </div>
  );
}

function Tracks({ title, tracks, current, none, onPick }: { title: string; tracks: JfTrack[]; current: number | undefined; none?: string; onPick(i: number): void }) {
  const list = none ? [{ index: -1, label: none }, ...tracks] : tracks;
  const on = current === undefined || !tracks.some((t) => t.index === current) ? -1 : current;
  return (
    <section class="jf-tracks">
      <h3>{title}</h3>
      <div class="jf-track-list" role="radiogroup" aria-label={title}>
        {list.map((t) => (
          <button key={t.index} role="radio" aria-checked={t.index === on} class={t.index === on ? "on" : ""} onClick={() => onPick(t.index)}>
            {t.label}
          </button>
        ))}
      </div>
    </section>
  );
}

type Run = (name: string, value?: number | boolean) => void;

function Transport({ n, here, run, children }: { n: JfNow; here?: JfHere; run: Run; children?: ComponentChildren }) {
  return (
    <div class="jf-transport">
      <button class="jf-key" onClick={() => run("previous")} aria-label={tr("Previous", "Précédent")}>
        <PrevIcon />
      </button>
      <button class="jf-key" disabled={!n.canSeek} onClick={() => run("skip", -10_000)} aria-label={tr("Back 10 seconds", "Reculer de 10 secondes")}>
        <Back10Icon />
      </button>
      <button class="jf-key main" onClick={() => run("playpause", !n.paused)} aria-label={n.paused ? tr("Play", "Lecture") : tr("Pause", "Pause")}>
        {n.paused ? <PlayIcon /> : <PauseIcon />}
      </button>
      <button class="jf-key" disabled={!n.canSeek} onClick={() => run("skip", 30_000)} aria-label={tr("Ahead 30 seconds", "Avancer de 30 secondes")}>
        <Ahead30Icon />
      </button>
      <button class="jf-key" disabled={here?.last} onClick={() => run("next")} aria-label={tr("Next", "Suivant")}>
        <NextIcon />
      </button>
      <button class="jf-key quiet" onClick={() => run("stop")} aria-label={tr("Stop", "Arrêter")}>
        <StopIcon />
      </button>
      {children}
    </div>
  );
}

const BARE_MS = 3500;

/** The film on this screen. A tap fills the Xeneon with it; there, a tap shows or hides the controls. */
function Film({ n, controls, full, setFull }: { n: JfNow; controls: ComponentChildren; full: boolean; setFull(v: boolean): void }) {
  const box = useRef<HTMLDivElement>(null);
  const [bare, setBare] = useState(false);
  const [touched, touch] = useState(0);
  useLayoutEffect(() => showIn(box.current!), []);
  useEffect(() => {
    const change = () => {
      setFull(document.fullscreenElement === box.current);
      setBare(false);
    };
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, []);
  // The controls leave the picture alone after a while, never while it is paused.
  useEffect(() => {
    if (!full || bare || n.paused) return;
    const t = setTimeout(() => setBare(true), BARE_MS);
    return () => clearTimeout(t);
  }, [full, bare, n.paused, touched]);
  // The Edge's own room at once, the whole screen when the host allows it (some refuse, or never answer).
  useLayoutEffect(() => {
    if (!full) return;
    setBare(false);
    if (document.fullscreenElement !== box.current) void box.current?.requestFullscreen?.().catch(() => {});
  }, [full]);
  const leave = () => {
    setFull(false);
    if (document.fullscreenElement) void document.exitFullscreen();
  };
  return (
    <div ref={box} class={`jf-film${full ? " full" : ""}${bare && !n.paused ? " bare" : ""}`} style={{ "--r": filmRatio() }} onPointerDownCapture={() => touch((v) => v + 1)}>
      <button
        class="jf-film-tap"
        onClick={() => (full ? setBare(!bare) : setFull(true))}
        aria-label={!full ? tr("Fill the screen", "Plein écran") : bare ? tr("Show the controls", "Afficher les commandes") : tr("Hide the controls", "Masquer les commandes")}
      />
      {isBuffering() && <span class="jf-film-wait">{tr("Loading…", "Chargement…")}</span>}
      {full && (
        <div class="jf-film-over">
          <header>
            <span>
              <strong>{n.title}</strong>
              {n.subtitle && <small>{n.subtitle}</small>}
            </span>
            <button class="jf-key small" onClick={leave} aria-label={tr("Leave full screen", "Quitter le plein écran")}>
              <ShrinkIcon />
            </button>
          </header>
          <footer>{controls}</footer>
        </div>
      )}
    </div>
  );
}

export function NowPage({ player, n, settings, here }: { player: JfPlayer; n: JfNow; settings: JfSettings; here?: JfHere }) {
  const { toast } = useNav();
  const [full, setFull] = useState(false);
  const now = useClock(!n.paused);
  const position = livePosition(n, now);
  const segment = settings.skip && n.canSeek ? segmentAt(n, position) : undefined;
  const run: Run = (name, value) => void command(name, value, player.deviceId).catch((e: Error) => toast(e.message, "error"));
  const chapter = n.chapters.length > 1 ? n.chapters.filter((c) => c.at <= position).at(-1) : undefined;
  const can = (c: string) => player.commands.includes(c);
  const side = n.audio.length > 1 || n.subs.length > 0 || n.volume !== undefined;
  const poster = pic(n.poster);
  const timeline = <Timeline n={n} position={position} onSeek={(v) => run("seek", v)} />;
  const transport = (
    <Transport n={n} here={here} run={run}>
      {segment && (
        <button class="jf-btn primary jf-skip" onClick={() => run("seek", segment.end)}>
          <SkipIcon />
          {skipLabel(segment.kind)}
        </button>
      )}
    </Transport>
  );
  return (
    <div class={`jf-now${side ? "" : " no-side"}${here?.video ? " film" : n.square ? " square" : ""}`}>
      {here?.video ? (
        <Film
          n={n}
          full={full}
          setFull={setFull}
          controls={
            <>
              {timeline}
              {transport}
            </>
          }
        />
      ) : poster ? (
        <img class="jf-now-poster" src={poster} alt="" />
      ) : (
        <span class="jf-now-poster none" />
      )}
      <div class="jf-now-main">
        <header class="jf-now-head">
          {n.subtitle && <p class="jf-now-sub">{n.subtitle}</p>}
          <h1>{n.title}</h1>
          {here?.video && (
            <button class="jf-key small quiet jf-fill" onClick={() => setFull(true)} aria-label={tr("Fill the screen", "Plein écran")}>
              <ExpandIcon />
            </button>
          )}
          <p class="jf-soft">
            {[chapter?.title, n.transcoding ? tr("Converted by the server", "Converti par le serveur") : undefined].filter(Boolean).join(" · ")}
          </p>
        </header>
        {timeline}
        {transport}
      </div>
      {side && (
        <aside class="jf-side">
          {n.volume !== undefined && (
            <div class="jf-volume">
              {(can("Mute") || can("ToggleMute")) && (
                <button class={`jf-key small${n.muted ? " on" : ""}`} aria-pressed={n.muted} aria-label={tr("Mute", "Couper le son")} onClick={() => run("mute", !n.muted)}>
                  <VolumeIcon off={n.muted} />
                </button>
              )}
              <Slider variant="bar" label={tr("Volume", "Volume")} min={0} max={100} value={n.volume} format={(v) => tr(`${v}%`, `${v} %`)} onChange={(v) => run("volume", v)} />
            </div>
          )}
          {n.audio.length > 1 && <Tracks title={tr("Audio", "Audio")} tracks={n.audio} current={n.audioIndex} onPick={(i) => run("audio", i)} />}
          {n.subs.length > 0 && (
            <Tracks title={tr("Subtitles", "Sous-titres")} tracks={n.subs} current={n.subIndex} none={tr("Off", "Désactivés")} onPick={(i) => run("subtitles", i)} />
          )}
        </aside>
      )}
    </div>
  );
}
