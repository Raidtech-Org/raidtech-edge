// The island lab's control page: the real screen (screen.html, at the Xeneon Edge's own size, scaled to fit) and a
// control for every input of the Edge Islands. Changes go to the screen live; the scenario is kept in the URL.
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { DEFAULT, SLOTS, STYLES, cases, decode, encode, make, type Scenario } from "./scenario.ts";
import "./lab.css";

type Opt<T> = [T, string][];

function Seg<T extends string | boolean | number>({ label, value, opts, set }: { label: string; value: T; opts: Opt<T>; set(v: T): void }) {
  return (
    <div class="row">
      <span class="lbl">{label}</span>
      <div class="seg" role="radiogroup" aria-label={label}>
        {opts.map(([v, t]) => (
          <button key={String(v)} role="radio" aria-checked={v === value} class={v === value ? "on" : ""} onClick={() => set(v)}>
            {t}
          </button>
        ))}
      </div>
    </div>
  );
}

function Num({ label, value, min, max, step = 1, set }: { label: string; value: number; min: number; max: number; step?: number; set(v: number): void }) {
  return (
    <label class="row">
      <span class="lbl">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onInput={(e) => set(Number((e.target as HTMLInputElement).value))} />
      <span class="val">{value}</span>
    </label>
  );
}

const YES: Opt<boolean> = [
  [false, "Off"],
  [true, "On"],
];

function Section({ title, children }: { title: string; children: preact.ComponentChildren }) {
  return (
    <section class="sec">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

const ALL_CASES = cases();

function Lab() {
  const [s, setS] = useState<Scenario>(() => (location.hash.length > 1 ? decode(location.hash) : make()));
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  // The screen's first scenario: later ones go by message (no reload, so the islands morph).
  const [src] = useState(() => `screen.html#${encode(s)}`);
  const portrait = s.orientation === "portrait";
  const W = portrait ? 720 : 2560;
  const H = portrait ? 2560 : 720;

  useEffect(() => {
    history.replaceState(null, "", `#${encode(s)}`);
    frame.current?.contentWindow?.postMessage({ type: "lab-scenario", scenario: s }, "*");
  }, [s]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(el.clientWidth / W, portrait ? 0.32 : 1));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [W, portrait]);

  const up = <K extends keyof Scenario>(k: K, v: Partial<Scenario[K]> | Scenario[K]) =>
    setS((o) => ({ ...o, [k]: typeof v === "object" && !Array.isArray(v) ? { ...(o[k] as object), ...v } : v }));
  const d = s.discord;
  const a = s.arc;
  const t = s.test;
  const muted = (id: string) => s.islands.muted.includes(id);
  const toggleMute = (id: string) => up("islands", { muted: muted(id) ? s.islands.muted.filter((x) => x !== id) : [...s.islands.muted, id] });

  return (
    <div class="lab">
      <header class="top">
        <h1>Edge Island lab</h1>
        <p class="sub">The real interface and Edges, fed made-up data. Every control below is an input the islands react to</p>
        <div class="tools">
          <select
            aria-label="Load a case"
            onChange={(e) => {
              const [gi, ci] = (e.target as HTMLSelectElement).value.split(":").map(Number);
              const c = ALL_CASES[gi!]?.cases[ci!];
              if (c) setS(structuredClone(c.s));
              (e.target as HTMLSelectElement).value = "";
            }}
          >
            <option value="">Load a case…</option>
            {ALL_CASES.map((g, gi) => (
              <optgroup key={g.title} label={g.title}>
                {g.cases.map((c, ci) => (
                  <option key={c.label} value={`${gi}:${ci}`}>
                    {c.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <button onClick={() => frame.current?.contentWindow?.postMessage({ type: "lab-replay" }, "*")}>Replay events</button>
          <button onClick={() => setS(make())}>Reset</button>
          <a class="btn" href="sheet.html">Contact sheet</a>
        </div>
      </header>

      <div class="screen-box" ref={box} style={{ height: `${H * scale}px` }}>
        <iframe ref={frame} title="Xeneon Edge screen" src={src} width={W} height={H} style={{ transform: `scale(${scale})` }} />
      </div>

      <div class="grid">
        <Section title="Screen">
          <Seg label="View" value={s.active} set={(v) => up("active", v)} opts={[["home", "Home"], ["edges", "Edges"], ["media", "Media"], ["discord", "EdgeCord"], ["arc-raiders", "RaiderFlare"], ["edgeplay", "EdgeStart"], ["helldivers", "DiverLink"], ["jellyfin", "EdgeFin"], ["captuwured", "Captuwured"]]} />
          <Seg label="Orientation" value={s.orientation} set={(v) => up("orientation", v)} opts={[["landscape", "2560 × 720"], ["portrait", "720 × 2560"]]} />
          <Seg label="Language" value={s.lang} set={(v) => up("lang", v)} opts={[["en", "English"], ["fr", "Français"]]} />
          <Seg label="Pop-ups stay" value={s.hold} set={(v) => up("hold", v)} opts={YES} />
        </Section>

        <Section title="Island settings">
          <Seg label="Islands" value={s.islands.enabled} set={(v) => up("islands", { enabled: v })} opts={YES} />
          <Seg label="Animations" value={s.islands.animations} set={(v) => up("islands", { animations: v })} opts={YES} />
          <Seg label="Lite mode" value={s.lite} set={(v) => up("lite", v)} opts={YES} />
          <Seg label="Quiet while playing" value={s.islands.quietInGame} set={(v) => up("islands", { quietInGame: v })} opts={YES} />
          <div class="row">
            <span class="lbl">Muted</span>
            <div class="seg">
              {(
                [
                  ["discord", "EdgeCord"],
                  ["arc-raiders", "RaiderFlare"],
                  ["flaresync", "FlareSync"],
                  ["edgeplay", "EdgeStart"],
                  ["helldivers", "DiverLink"],
                  ["jellyfin", "EdgeFin"],
                  ["captuwured", "Captuwured"],
                ] as const
              ).map(([id, n]) => (
                <button key={id} role="switch" aria-checked={muted(id)} class={muted(id) ? "on" : ""} onClick={() => toggleMute(id)}>
                  {n}
                </button>
              ))}
            </div>
          </div>
        </Section>

        <Section title="Styles worn">
          {/* One row per slot, one button per style of the repository (cosmetics/*): a new style shows up by itself. */}
          {SLOTS.map((slot) => (
            <Seg
              key={slot}
              label={slot[0]!.toUpperCase() + slot.slice(1)}
              value={s.skins[slot] ?? ""}
              set={(v) => up("skins", { [slot]: v })}
              opts={[["", "None"], ...STYLES.filter((st) => st.slot === slot).map((st): [string, string] => [st.id, st.name])]}
            />
          ))}
        </Section>

        <Section title="EdgeCord">
          <Seg label="Shows" value={d.mode} set={(v) => up("discord", { mode: v })} opts={[["off", "Nothing"], ["call", "Call"], ["ring", "Incoming call"], ["message", "Message"], ["join", "Someone joins"], ["leave", "Someone leaves"], ["friend", "Friend in voice"], ["opened", "Favorite channel opens"]]} />
          <Num label="People in the call" value={d.people} min={1} max={8} set={(v) => up("discord", { people: v })} />
          <Seg label="Speaking" value={d.speaking} set={(v) => up("discord", { speaking: v })} opts={[["none", "Nobody"], ["one", "One"], ["two", "Two"], ["hidden", "Someone behind +N"]]} />
          <Seg label="Avatars" value={d.avatars} set={(v) => up("discord", { avatars: v })} opts={[[true, "Pictures"], [false, "Initials"]]} />
          <Seg label="Mic" value={d.deaf ? "deaf" : d.mute ? "mute" : "on"} set={(v) => up("discord", { mute: v === "mute", deaf: v === "deaf" })} opts={[["on", "On"], ["mute", "Muted"], ["deaf", "Deafened"]]} />
          <Num label="Messages waiting" value={d.messages} min={1} max={3} set={(v) => up("discord", { messages: v })} />
          <Seg label="Message kind" value={d.mention} set={(v) => up("discord", { mention: v })} opts={[[false, "Direct message"], [true, "Mention"]]} />
          <Seg label="Long text" value={d.long} set={(v) => up("discord", { long: v })} opts={YES} />
          <Seg label="Streamer mode" value={d.streamer} set={(v) => up("discord", { streamer: v })} opts={YES} />
        </Section>

        <Section title="RaiderFlare">
          <Seg label="Shows" value={a.mode} set={(v) => up("arc", { mode: v })} opts={[["off", "Nothing"], ["raid", "Raid"], ["reminder", "Reminder"]]} />
          <Num label="Health" value={a.health} min={0} max={100} set={(v) => up("arc", { health: v })} />
          <Num label="Shield" value={a.shield} min={0} max={100} set={(v) => up("arc", { shield: v })} />
          <Seg label="Magazine" value={a.ammo} set={(v) => up("arc", { ammo: v })} opts={[["ok", "Full"], ["low", "Low"], ["empty", "Empty"]]} />
          <Seg label="Downed" value={a.downed} set={(v) => up("arc", { downed: v })} opts={YES} />
          <Seg label="Voice open" value={a.voice} set={(v) => up("arc", { voice: v })} opts={[["none", "No"], ["party", "Party"], ["proximity", "Proximity"], ["both", "Both"]]} />
          <Seg label="Reminder" value={a.started} set={(v) => up("arc", { started: v })} opts={[[false, "In 3 min"], [true, "Started"]]} />
          <Seg label="Condition" value={a.condition} set={(v) => up("arc", { condition: v })} opts={[["Matriarch", "Matriarch"], ["Night Raid", "Night Raid"], ["Cold Snap", "Cold Snap"], ["Electromagnetic Storm", "Storm"], ["Unknown", "No art"]]} />
        </Section>

        <Section title="FlareSync (RaiderFlare add-on)">
          <Seg label="Pop-up" value={s.flare.mode} set={(v) => up("flare", { mode: v })} opts={[["off", "Nothing"], ["quest-step", "Quest step"], ["quest-ready", "Quest ready"], ["station", "Workshop"], ["raid", "Raid synced"]]} />
        </Section>

        <Section title="EdgeStart">
          <Seg label="Shows" value={s.edgeplay.mode} set={(v) => up("edgeplay", { mode: v })} opts={[["off", "Nothing"], ["game", "A game running"]]} />
          <Seg label="Cover" value={s.edgeplay.cover} set={(v) => up("edgeplay", { cover: v })} opts={[[true, "Yes"], [false, "No (letter)"]]} />
          <Seg label="Art behind" value={s.edgeplay.hero} set={(v) => up("edgeplay", { hero: v })} opts={YES} />
          <Seg label="Long name" value={s.edgeplay.long} set={(v) => up("edgeplay", { long: v })} opts={YES} />
        </Section>

        <Section title="DiverLink">
          <Seg label="Pop-up" value={s.diver.mode} set={(v) => up("diver", { mode: v })} opts={[["off", "Nothing"], ["order", "New order"], ["defense", "Defense"], ["held", "Held"], ["lost", "Lost"], ["liberated", "Liberated"]]} />
          <Seg label="Long planet name" value={s.diver.long} set={(v) => up("diver", { long: v })} opts={YES} />
        </Section>

        <Section title="EdgeFin">
          <Seg label="Plays" value={s.fin.mode} set={(v) => up("fin", { mode: v })} opts={[["off", "Nothing"], ["film", "Film"], ["skip", "Opening (skip)"], ["paused", "Paused"], ["music", "Music"]]} />
          <Seg label="Pictures" value={s.fin.art} set={(v) => up("fin", { art: v })} opts={[[true, "Yes"], [false, "No (icon)"]]} />
          <Seg label="Plays on" value={s.fin.here} set={(v) => up("fin", { here: v })} opts={[[false, "A TV"], [true, "The Xeneon"]]} />
          <Seg label="Long name" value={s.fin.long} set={(v) => up("fin", { long: v })} opts={YES} />
        </Section>

        <Section title="Captuwured">
          <Seg label="Shows" value={s.captuwured.mode} set={(v) => up("captuwured", { mode: v })} opts={[["off", "Nothing"], ["clip", "Clip saved"], ["screenshot", "Screenshot saved"], ["failed", "Failed"]]} />
          <Seg label="Long text" value={s.captuwured.long} set={(v) => up("captuwured", { long: v })} opts={YES} />
        </Section>

        <Section title="Test Edge (any third-party Edge)">
          <Seg label="Shows" value={t.on} set={(v) => up("test", { on: v })} opts={YES} />
          <Seg label="Priority" value={t.priority} set={(v) => up("test", { priority: v })} opts={[["call", "Call"], ["alert", "Alert"], ["live", "Live"], ["info", "Info"]]} />
          <Seg label="Tone" value={t.tone} set={(v) => up("test", { tone: v })} opts={[["", "None"], ["ring", "Ring"], ["live", "Live"], ["join", "Join"], ["leave", "Leave"], ["danger", "Danger"]]} />
          <Seg label="Size" value={t.size} set={(v) => up("test", { size: v })} opts={[["compact", "Compact"], ["wide", "Wide"]]} />
          <Seg
            label="Leading"
            value={t.leading}
            set={(v) => up("test", { leading: v })}
            opts={[["none", "None"], ["faces", "Faces"], ["image", "Picture"], ["round", "Round"], ["poster", "Poster"], ["ring", "Ring 60 %"], ["icon", "Icon"], ["icon-color", "Coloured icon"], ["meters", "Meters"]]}
          />
          <Seg label="Title" value={t.title} set={(v) => up("test", { title: v })} opts={YES} />
          <Seg label="Subtitle" value={t.subtitle} set={(v) => up("test", { subtitle: v })} opts={YES} />
          <Num label="Badge" value={t.badge} min={0} max={12} set={(v) => up("test", { badge: v })} />
          <Seg label="Clock" value={t.timer} set={(v) => up("test", { timer: v })} opts={[["", "None"], ["long", "h:mm:ss"], ["short", "h:mm"]]} />
          <Seg label="Live dot" value={t.live} set={(v) => up("test", { live: v })} opts={YES} />
          <Seg label="Time bar" value={t.progress} set={(v) => up("test", { progress: v })} opts={[[0, "None"], [8000, "8 s"], [600000, "10 min"]]} />
          <Seg label="Art behind" value={t.backdrop} set={(v) => up("test", { backdrop: v })} opts={YES} />
          <Seg label="Blurred" value={t.blur} set={(v) => up("test", { blur: v })} opts={YES} />
          <Seg
            label="Buttons"
            value={t.actions}
            set={(v) => up("test", { actions: v })}
            opts={[["none", "None"], ["plain", "One"], ["pressed", "Pressed"], ["danger", "Danger"], ["accept-pulse", "Decline + answer"], ["hold", "Hold"], ["three", "Three"]]}
          />
          <Seg label="Slim view" value={t.slim} set={(v) => up("test", { slim: v })} opts={[["picture", "Picture only"], ["same", "Same as whole"]]} />
          <Seg label="Part of a game" value={t.game} set={(v) => up("test", { game: v })} opts={YES} />
          <Seg label="Notification" value={t.notify} set={(v) => up("test", { notify: v })} opts={YES} />
        </Section>

        <Section title="Old-style Edge">
          <Seg label="Draws its own pill" value={s.legacy} set={(v) => up("legacy", v)} opts={YES} />
        </Section>
      </div>
      <p class="foot">Tap the islands, their buttons and the dots on the screen: they work. Defaults: {JSON.stringify(DEFAULT.islands)}</p>
    </div>
  );
}

render(<Lab />, document.getElementById("lab")!);
