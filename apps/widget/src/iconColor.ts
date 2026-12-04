/**
 * The dominant color of an icon (an app's icon on the Applications page): the most present vivid color,
 * a grey for a grey icon. Read once per icon from a small copy of it (the hub serves its images to any origin).
 */
import { useEffect, useState } from "preact/hooks";

const cache = new Map<string, string | null>();
const waiting = new Map<string, Promise<string | null>>();

/** Side of the copy that is read: enough for an icon's colors. */
const SIDE = 32;

function measure(src: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onerror = () => resolve(null);
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = SIDE;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, SIDE, SIDE);
        resolve(dominant(ctx.getImageData(0, 0, SIDE, SIDE).data));
      } catch {
        resolve(null);
      }
    };
    img.src = src;
  });
}

/**
 * Pixels go into boxes of close colors; each counts more when it is vivid (a white or black outline must not
 * win over the logo's color). The heaviest box gives the color, its pixels averaged.
 */
export function dominant(px: Uint8ClampedArray): string | null {
  const boxes = new Map<number, { w: number; r: number; g: number; b: number }>();
  let grey = { n: 0, r: 0, g: 0, b: 0 };
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3]! < 160) continue;
    const r = px[i]!;
    const g = px[i + 1]!;
    const b = px[i + 2]!;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max ? (max - min) / max : 0;
    grey = { n: grey.n + 1, r: grey.r + r, g: grey.g + g, b: grey.b + b };
    if (sat < 0.25 || max < 40) continue;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const w = sat * sat * (max / 255);
    const box = boxes.get(key) ?? { w: 0, r: 0, g: 0, b: 0 };
    box.w += w;
    box.r += r * w;
    box.g += g * w;
    box.b += b * w;
    boxes.set(key, box);
  }
  if (!grey.n) return null;
  let best: { w: number; r: number; g: number; b: number } | undefined;
  for (const box of boxes.values()) if (!best || box.w > best.w) best = box;
  // Hardly any color (a grey or black-and-white icon): its average grey.
  if (!best || best.w < grey.n * 0.03) return css(grey.r / grey.n, grey.g / grey.n, grey.b / grey.n);
  return css(best.r / best.w, best.g / best.w, best.b / best.w);
}

/** A color too dark to be seen on the dark tile is brought up. */
function css(r: number, g: number, b: number): string {
  const max = Math.max(r, g, b, 1);
  const lift = max < 150 ? 150 / max : 1;
  const c = (v: number) => Math.round(Math.min(255, v * lift));
  return `rgb(${c(r)} ${c(g)} ${c(b)})`;
}

/** The icon's dominant color, once it is read (undefined meanwhile, or when it cannot be read). */
export function useIconColor(src?: string): string | undefined {
  const [color, setColor] = useState(() => (src ? cache.get(src) ?? undefined : undefined));
  useEffect(() => {
    if (!src) return setColor(undefined);
    if (cache.has(src)) return setColor(cache.get(src) ?? undefined);
    let alive = true;
    let job = waiting.get(src);
    if (!job) {
      job = measure(src).then((c) => {
        cache.set(src, c);
        waiting.delete(src);
        return c;
      });
      waiting.set(src, job);
    }
    void job.then((c) => alive && setColor(c ?? undefined));
    return () => {
      alive = false;
    };
  }, [src]);
  return color;
}
