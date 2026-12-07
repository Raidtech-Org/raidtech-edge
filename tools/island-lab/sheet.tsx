// The island lab's contact sheet: every case of scenario.ts side by side, cropped to the band the islands live in.
// Most cases are the islands alone (screen.html?strip: the real islands and Edges at the screen's size, no dock, no
// view); the "In context" ones are the whole screen. Static: for a look at all of them at once, and a PNG to compare
// before and after.
import { render } from "preact";
import { useRef, useState } from "preact/hooks";
import { cases, encode, type Case } from "./scenario.ts";
import "./lab.css";

/** The screen is drawn at its own size, then scaled; only the part around the islands is kept. */
const SCALE = 0.6;
/** The part kept, in screen pixels: the band the islands live in, as wide as they need. */
const CROP_W = 1240;
const BAND = 168;

/** Where the islands are on the screen (they dodge the view's buttons): the crop follows them. */
function islandsLeft(frame: HTMLIFrameElement): number | undefined {
  const doc = frame.contentDocument;
  const parts = [...(doc?.querySelectorAll<HTMLElement>(".hisl-host > :not(.hisl-measure)") ?? [])].filter((e) => e.offsetWidth > 0);
  if (!parts.length) return undefined;
  const rects = parts.map((e) => e.getBoundingClientRect());
  const left = Math.min(...rects.map((r) => r.left));
  const right = Math.max(...rects.map((r) => r.right));
  return (left + right) / 2;
}

function Cell({ c }: { c: Case }) {
  const portrait = c.s.orientation === "portrait";
  const w = portrait ? 720 : 2560;
  const h = portrait ? 2560 : 720;
  const cropW = Math.min(w, CROP_W);
  const band = portrait ? 240 : BAND;
  const frame = useRef<HTMLIFrameElement>(null);
  const [x, setX] = useState((w - cropW) / 2);
  // Reset: the case starts again from scratch (a new screen), to see its entry and morphs again or bring back a
  // pop-up that ran out.
  const [run, setRun] = useState(0);
  const reset = () => {
    setX((w - cropW) / 2);
    setRun((n) => n + 1);
  };
  // Once the scenario is in, center the crop on the islands; once more after their morphs and, in context, a glide aside.
  const center = () => {
    const mid = frame.current && islandsLeft(frame.current);
    if (mid !== undefined) setX(Math.max(0, Math.min(w - cropW, Math.round(mid - cropW / 2))));
  };
  const follow = () => {
    const win = frame.current?.contentWindow as (Window & { __labReady?: boolean }) | null | undefined;
    if (!win?.__labReady) return void setTimeout(follow, 100);
    center();
    for (const ms of c.context ? [1200, 3000] : [1200]) setTimeout(center, ms);
  };
  return (
    <figure class={`cell${portrait ? " portrait" : ""}${c.context ? " context" : ""}`}>
      <div class="crop" style={{ width: `${cropW * SCALE}px`, height: `${band * SCALE}px` }}>
        <iframe
          key={run}
          ref={frame}
          title={c.label}
          src={`screen.html${c.context ? "" : "?strip"}#${encode(c.s)}`}
          width={w}
          height={h}
          style={{ transform: `scale(${SCALE}) translateX(${-x}px)` }}
          loading="eager"
          onLoad={follow}
        />
      </div>
      <figcaption>
        <a href={`index.html#${encode(c.s)}`}>{c.label}</a>
        <button class="reset" type="button" onClick={reset} title={`Start "${c.label}" again`}>
          Reset
        </button>
      </figcaption>
    </figure>
  );
}

function Sheet() {
  const groups = cases();
  const total = groups.reduce((n, g) => n + g.cases.length, 0);
  const context = groups.reduce((n, g) => n + g.cases.filter((c) => c.context).length, 0);
  return (
    <div class="sheet">
      <header class="top">
        <h1>Edge Island contact sheet</h1>
        <p class="sub">
          {total} cases at 60 %: the real islands and Edges at the screen's size (2560 × 720 or 720 × 2560), alone, or on the whole screen for the {context} in context. A caption opens the case in the lab
        </p>
        <div class="tools">
          <a class="btn" href="sheet.png">As a picture</a>
          <a class="btn" href="index.html">Interactive lab</a>
        </div>
      </header>
      {groups.map((g) => (
        <section key={g.title} class="group">
          <h2>{g.title}</h2>
          <p class="note">{g.note}</p>
          <div class="cells">
            {g.cases.map((c) => (
              <Cell key={c.label} c={c} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

render(<Sheet />, document.getElementById("lab")!);
