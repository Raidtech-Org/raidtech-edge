// Behind the pages, blurred: a radar wider than the screen and, one at a time, an arc in one of the game's four colors
// crossing it from a direction drawn at random (each of eight directions comes once before any comes again).
import { useEffect, useRef } from "preact/hooks";
import { useArc, useLite } from "./store.ts";

const COLORS = ["#e2271e", "#ffc11e", "#2bd46c", "#3b8cff"];
/** The look was settled on a 680 px wide preview: line, glow and blur grow with the screen from there. */
const REF = 680;
const FPS = 30;

interface Arc {
  p0: [number, number];
  c: [number, number];
  p3: [number, number];
  col: string;
  t: number;
  dur: number;
}
const HOLD = 1;
const FADE = 1.4;
const PAUSE = 0.5;

const shuffle = (a: number[]) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const x = a[i]!;
    a[i] = a[j]!;
    a[j] = x;
  }
  return a;
};

function picker() {
  let bag: number[] = [];
  let lastSec = -1;
  let lastCol = -1;
  return (w: number, h: number): Arc => {
    if (!bag.length) {
      bag = shuffle([0, 1, 2, 3, 4, 5, 6, 7]);
      if (bag[0] === lastSec) bag.push(bag.shift()!);
    }
    const sec = bag.shift()!;
    lastSec = sec;
    const dir = ((sec + Math.random()) * Math.PI) / 4;
    const big = Math.hypot(w, h) / 2;
    const ux = Math.cos(dir), uy = Math.sin(dir), px = -uy, py = ux;
    const off = (Math.random() - 0.5) * Math.min(w, h) * 0.9;
    const mx = w / 2 + px * off, my = h / 2 + py * off;
    const bend = (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.45) * big * 2;
    let ci: number;
    do ci = Math.floor(Math.random() * 4);
    while (ci === lastCol);
    lastCol = ci;
    return {
      p0: [mx - ux * big * 1.1, my - uy * big * 1.1],
      c: [mx + px * bend, my + py * bend],
      p3: [mx + ux * big * 1.1, my + uy * big * 1.1],
      col: COLORS[ci]!,
      t: 0,
      dur: 2.6 + Math.random() * 1.4,
    };
  };
}

const at = (a: Arc, u: number): [number, number] => {
  const v = 1 - u;
  return [v * v * a.p0[0] + 2 * v * u * a.c[0] + u * u * a.p3[0], v * v * a.p0[1] + 2 * v * u * a.c[1] + u * u * a.p3[1]];
};

/** The radar's fixed lines, drawn once per size: rings, a graduated ring, the sight lines. */
function grid(w: number, h: number, k: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const cx = w / 2, cy = h / 2, r = Math.max(w, h) * 0.56;
  g.strokeStyle = "rgba(220,228,245,0.45)";
  g.lineWidth = Math.max(1, k * 0.9);
  for (let i = 1; i <= 8; i++) {
    g.beginPath();
    g.arc(cx, cy, (r * i) / 8, 0, Math.PI * 2);
    g.stroke();
  }
  const rr = r * 0.5;
  for (let i = 0; i < 360; i++) {
    const a = (i / 360) * Math.PI * 2, l = (i % 10 ? 4 : 10) * k;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    g.lineTo(cx + Math.cos(a) * (rr + l), cy + Math.sin(a) * (rr + l));
    g.stroke();
  }
  g.globalAlpha = 0.6;
  g.beginPath();
  g.moveTo(0, cy);
  g.lineTo(w, cy);
  g.moveTo(cx, 0);
  g.lineTo(cx, h);
  const d = Math.max(w, h);
  for (const s of [-1, 1]) {
    g.moveTo(cx - d * s, cy - d);
    g.lineTo(cx + d * s, cy + d);
  }
  g.stroke();
  return c;
}

/** Still (animations off): the radar and one arc drawn in full. */
export function RadarBackdrop({ still }: { still: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const next = picker();
    let w = 0, h = 0, k = 1, lines: HTMLCanvasElement | undefined, arc: Arc | undefined;
    let ang = 0, raf = 0, last = performance.now(), acc = 0;

    const size = () => {
      w = cv.clientWidth;
      h = cv.clientHeight;
      if (!w || !h) return false;
      cv.width = w;
      cv.height = h;
      k = Math.max(w, h) / REF;
      cv.style.filter = `blur(${Math.round(3.5 * k)}px)`;
      lines = grid(w, h, k);
      arc = next(w, h);
      if (still) arc.t = arc.dur;
      return true;
    };

    const draw = () => {
      if (!lines || !arc) return;
      ctx.clearRect(0, 0, w, h);
      ctx.globalAlpha = 0.6;
      ctx.drawImage(lines, 0, 0);
      const cx = w / 2, cy = h / 2;
      if (!still && "createConicGradient" in ctx) {
        const g = ctx.createConicGradient(ang - 0.6, cx, cy);
        g.addColorStop(0, "rgba(200,220,255,0)");
        g.addColorStop(0.095, "rgba(200,220,255,0.16)");
        g.addColorStop(0.0955, "rgba(200,220,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      const head = Math.min(1, arc.t / arc.dur);
      const gone = arc.t - arc.dur - HOLD;
      const alpha = still ? 1 : gone > 0 ? Math.max(0, 1 - gone / FADE) : 1;
      if (head <= 0 || alpha <= 0) return;
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = arc.col;
      ctx.beginPath();
      for (let i = 0; i <= 120; i++) {
        const [x, y] = at(arc, (head * i) / 120);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      // A wide faint stroke under the line for the glow, the line itself on top.
      ctx.globalAlpha = 0.3 * alpha;
      ctx.lineWidth = 14 * k;
      ctx.stroke();
      ctx.globalAlpha = 0.95 * alpha;
      ctx.lineWidth = 5 * k;
      ctx.stroke();
      if (head < 1) {
        const [x, y] = at(arc, head);
        ctx.fillStyle = "#fff";
        ctx.globalAlpha = 0.35;
        ctx.beginPath();
        ctx.arc(x, y, 7.5 * 2 * k, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(x, y, 7.5 * k, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      acc += dt;
      if (acc < 1 / FPS) return;
      if (!arc) return;
      ang += acc * 0.7;
      arc.t += acc;
      acc = 0;
      if (arc.t > arc.dur + HOLD + FADE + PAUSE) arc = next(w, h);
      draw();
    };

    const ro = new ResizeObserver(() => {
      if (size()) draw();
    });
    ro.observe(cv);
    if (size()) draw();
    if (!still) raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [still]);
  return <canvas ref={ref} class="ar-radar" aria-hidden="true" />;
}

/** The backdrop as the player set it: none when the radar is off, still when the animations are. */
export function ArcBackdrop() {
  const s = useArc();
  const lite = useLite();
  if (s?.raid.radar === false) return null;
  return <RadarBackdrop still={lite || s?.raid.animations === false} />;
}
