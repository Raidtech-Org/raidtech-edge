// Draws original art for the made-up games (cover 600x900, hero 1920x620, header 920x430, logo 1000x360 see-through)
// and renders it to PNG with headless Edge.   node gen-art.mjs [key]
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GAMES } from "./games.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = path.join(HERE, "..", "..", "..", ".demo", "edgestart");
const OUT = path.join(WORK, "art");
fs.mkdirSync(OUT, { recursive: true });
const only = process.argv[2];

function rng(seed) {
  let s = [...seed].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const f = (n) => Math.round(n * 10) / 10;
const stars = (r, W, H, n, color, maxY = 1) =>
  Array.from({ length: n }, () => `<circle cx="${f(r() * W)}" cy="${f(r() * H * maxY)}" r="${f(0.6 + r() * 1.8 * (W / 600))}" fill="${color}" opacity="${f(0.3 + r() * 0.7)}"/>`).join("");
const sky = (id, a, b) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
function mountains(r, W, H, base, amp, color, n = 7) {
  let d = `M0 ${H}L0 ${f(base)}`;
  for (let i = 1; i <= n; i++) d += `L${f((i - 0.5) * (W / n))} ${f(base - amp * (0.4 + r() * 0.6))}L${f(i * (W / n))} ${f(base - amp * r() * 0.3)}`;
  return `<path d="${d}L${W} ${H}Z" fill="${color}"/>`;
}
const mix = (a, b, t) => {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("")}`;
};

/** The picture without its title, for a W x H box. */
function scene(g, W, H) {
  const [c0, c1, c2] = g.c;
  const r = rng(g.key + W);
  const m = Math.min(W, H);
  const defs = [sky("sky", c0, mix(c0, c1, 0.75))];
  let body = "";
  switch (g.motif) {
    case "sun": {
      const cy = H * 0.56, R = m * 0.3, sea = H * 0.64;
      defs.push(`<linearGradient id="sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c2}"/><stop offset="1" stop-color="${c1}"/></linearGradient>`);
      defs.push(`<clipPath id="cut">${Array.from({ length: 9 }, (_, i) => `<rect x="0" y="${f(cy - R + i * (R / 4.5))}" width="${W}" height="${f(R / 4.5 - Math.max(0, i - 3) * (R / 60))}"/>`).join("")}</clipPath>`);
      body += `<rect width="${W}" height="${H}" fill="url(#sky)"/>${stars(r, W, H, 40, c2, 0.4)}<circle cx="${W / 2}" cy="${f(cy)}" r="${f(R)}" fill="url(#sun)" clip-path="url(#cut)"/>`;
      body += `<rect y="${f(sea)}" width="${W}" height="${f(H - sea)}" fill="${c0}"/>`;
      for (let i = 0; i < 14; i++) { const w = R * (1.6 - i * 0.1) * (0.6 + r() * 0.4); body += `<rect x="${f(W / 2 - w / 2)}" y="${f(sea + 8 + i * (H - sea) / 15)}" width="${f(w)}" height="${f(2 + i * 0.6)}" rx="2" fill="${c1}" opacity="${f(0.75 - i * 0.045)}"/>`; }
      break;
    }
    case "road": {
      const hz = H * 0.56;
      body += `<rect width="${W}" height="${H}" fill="url(#sky)"/>${stars(r, W, H, 50, "#fff", 0.45)}`;
      body += `<circle cx="${W / 2}" cy="${f(hz)}" r="${f(m * 0.26)}" fill="${c1}" opacity=".9"/>`;
      body += mountains(r, W, H, hz, m * 0.16, mix(c0, "#000000", 0.3), 9);
      body += `<rect y="${f(hz)}" width="${W}" height="${f(H - hz)}" fill="${c0}"/>`;
      for (let i = -12; i <= 12; i++) body += `<line x1="${W / 2}" y1="${f(hz)}" x2="${f(W / 2 + i * W * 0.16)}" y2="${H}" stroke="${c2}" stroke-width="${f(m / 260)}" opacity=".7"/>`;
      for (let i = 1; i < 12; i++) { const y = hz + (H - hz) * Math.pow(i / 11, 2.2); body += `<line x1="0" y1="${f(y)}" x2="${W}" y2="${f(y)}" stroke="${c2}" stroke-width="${f(m / 260)}" opacity=".7"/>`; }
      break;
    }
    case "planet": {
      const cx = W * 0.6, cy = H * 0.46, R = m * 0.3;
      defs.push(`<radialGradient id="pl" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="${c2}"/><stop offset=".45" stop-color="${c1}"/><stop offset="1" stop-color="${c0}"/></radialGradient>`);
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>${stars(r, W, H, 140, "#fff")}`;
      body += `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(R * 1.9)}" ry="${f(R * 0.45)}" fill="none" stroke="${c2}" stroke-width="${f(m / 50)}" opacity=".5" transform="rotate(-14 ${f(cx)} ${f(cy)})"/>`;
      body += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(R)}" fill="url(#pl)"/>`;
      body += `<path d="M${f(cx - R * 1.9)} ${f(cy)}A${f(R * 1.9)} ${f(R * 0.45)} 0 0 0 ${f(cx + R * 1.9)} ${f(cy)}" fill="none" stroke="${c2}" stroke-width="${f(m / 50)}" opacity=".8" transform="rotate(-14 ${f(cx)} ${f(cy)})"/>`;
      body += `<circle cx="${f(W * 0.2)}" cy="${f(H * 0.72)}" r="${f(m * 0.06)}" fill="${c1}" opacity=".85"/>`;
      break;
    }
    case "comets": {
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>`;
      for (let i = 0; i < 60; i++) body += `<rect x="${f(r() * W)}" y="${f(r() * H)}" width="${f(m / 90)}" height="${f(m / 90)}" fill="${c2}" opacity=".25" transform="rotate(45 ${f(r() * W)} ${f(r() * H)})"/>`;
      for (let i = 0; i < 6; i++) {
        const x = W * (0.15 + r() * 0.75), y = H * (0.25 + r() * 0.65), s = m * (0.035 + r() * 0.05), L = s * 7;
        body += `<path d="M${f(x)} ${f(y - s)}L${f(x - L)} ${f(y - L * 0.55)}L${f(x)} ${f(y + s)}Z" fill="${i % 2 ? c2 : c1}" opacity=".55"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(s)}" fill="${i % 2 ? c2 : c1}"/>`;
      }
      break;
    }
    case "forest": {
      defs.push(`<radialGradient id="glow"><stop offset="0" stop-color="${c2}" stop-opacity=".9"/><stop offset="1" stop-color="${c2}" stop-opacity="0"/></radialGradient>`);
      body += `<rect width="${W}" height="${H}" fill="url(#sky)"/>${stars(r, W, H, 30, c2, 0.3)}`;
      for (let row = 0; row < 4; row++) {
        const base = H * (0.55 + row * 0.13), col = mix(c1, c0, 0.25 + row * 0.25), n = 9 + row * 2;
        for (let i = -1; i <= n; i++) { const x = (i + r() * 0.6) * (W / n), h = H * (0.22 + r() * 0.12), w = (W / n) * 0.9; body += `<path d="M${f(x)} ${f(base - h)}L${f(x + w / 2)} ${f(base)}L${f(x - w / 2)} ${f(base)}Z" fill="${col}"/>`; }
        body += `<rect y="${f(base - 1)}" width="${W}" height="${f(H - base + 1)}" fill="${col}"/>`;
        if (row === 1) body += `<circle cx="${f(W * 0.62)}" cy="${f(H * 0.66)}" r="${f(m * 0.22)}" fill="url(#glow)"/><rect x="${f(W * 0.62 - m * 0.025)}" y="${f(H * 0.64)}" width="${f(m * 0.05)}" height="${f(m * 0.07)}" rx="${f(m * 0.01)}" fill="${c2}"/>`;
      }
      break;
    }
    case "city": {
      body += `<rect width="${W}" height="${H}" fill="url(#sky)"/>${stars(r, W, H, 50, "#fff", 0.4)}<circle cx="${f(W * 0.78)}" cy="${f(H > W ? H * 0.3 : H * 0.22)}" r="${f(m * 0.1)}" fill="${c2}"/>`;
      for (let layer = 0; layer < 2; layer++) {
        let x = -10;
        const col = layer ? c0 : mix(c0, c1, 0.4);
        while (x < W) {
          const w = m * (0.08 + r() * 0.1), h = H * (0.18 + r() * (layer ? 0.32 : 0.45));
          body += `<rect x="${f(x)}" y="${f(H - h)}" width="${f(w)}" height="${f(h)}" fill="${col}"/>`;
          if (layer) for (let wy = H - h + 10; wy < H - 8; wy += m / 28) for (let wx = x + 6; wx < x + w - 8; wx += m / 40) if (r() > 0.55) body += `<rect x="${f(wx)}" y="${f(wy)}" width="${f(m / 90)}" height="${f(m / 70)}" fill="${r() > 0.5 ? c2 : c1}"/>`;
          x += w + m * 0.01;
        }
      }
      break;
    }
    case "waves": {
      body += `<rect width="${W}" height="${H}" fill="url(#sky)"/><circle cx="${f(W * 0.3)}" cy="${f(H * 0.3)}" r="${f(m * 0.12)}" fill="${c2}" opacity=".9"/>`;
      body += `<path d="M${f(W * 0.62)} ${f(H * 0.58)}L${f(W * 0.62)} ${f(H * 0.36)}L${f(W * 0.74)} ${f(H * 0.58)}Z" fill="${c2}"/><path d="M${f(W * 0.55)} ${f(H * 0.6)}H${f(W * 0.78)}L${f(W * 0.74)} ${f(H * 0.64)}H${f(W * 0.58)}Z" fill="${c0}"/>`;
      for (let i = 0; i < 5; i++) {
        const y = H * (0.62 + i * 0.08), a = m * 0.03, k = W / (3 + i);
        let d = `M0 ${f(y)}`;
        for (let x = 0; x <= W + k; x += k) d += `Q${f(x + k / 2)} ${f(y - a * (i % 2 ? 1 : -1))} ${f(x + k)} ${f(y)}`;
        body += `<path d="${d}V${H}H0Z" fill="${mix(c1, c0, 0.2 + i * 0.18)}"/>`;
      }
      break;
    }
    case "peaks": {
      body += `<rect width="${W}" height="${H}" fill="url(#sky)"/>`;
      for (let i = 0; i < 3; i++) {
        const base = H * (0.6 + i * 0.14), col = mix(c1, c0, 0.15 + i * 0.35);
        let d = `M0 ${H}L0 ${f(base)}`;
        const n = 4 + i;
        for (let k = 0; k < n; k++) { const x = (k + 0.5) * (W / n), peak = base - H * (0.22 + r() * 0.15) * (1 - i * 0.2); d += `L${f(x)} ${f(peak)}L${f((k + 1) * (W / n))} ${f(base - H * 0.05)}`; if (i === 0) body += ""; }
        body += `<path d="${d}L${W} ${H}Z" fill="${col}"/>`;
        if (i === 0) for (let k = 0; k < n; k++) { const x = (k + 0.5) * (W / n); body += `<path d="M${f(x)} ${f(base - H * 0.3)}l${f(m * 0.06)} ${f(m * 0.09)}h${f(-m * 0.12)}Z" fill="${c2}" opacity=".0"/>`; }
      }
      for (let i = 0; i < 3; i++) body += `<path d="M${f(W * (0.2 + i * 0.3))} ${f(H * 0.25 + i * 20)}l${f(m * 0.08)} ${f(m * 0.012)}l${f(-m * 0.08)} ${f(m * 0.012)}z" fill="${c2}" opacity=".7"/>`;
      break;
    }
    case "bloom": {
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>`;
      const cx = W / 2, cy = H * 0.55;
      for (let ring = 0; ring < 3; ring++) for (let k = 0; k < 10; k++) body += `<ellipse cx="${f(cx)}" cy="${f(cy - m * (0.22 - ring * 0.06))}" rx="${f(m * (0.07 - ring * 0.012))}" ry="${f(m * (0.2 - ring * 0.05))}" fill="${ring === 1 ? c2 : c1}" opacity="${f(0.85 - ring * 0.1)}" transform="rotate(${k * 36 + ring * 18} ${f(cx)} ${f(cy)})"/>`;
      body += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(m * 0.06)}" fill="${c0}" stroke="${c2}" stroke-width="${f(m / 80)}"/>`;
      break;
    }
    case "stars": {
      body += `<rect width="${W}" height="${H}" fill="url(#sky)"/>${stars(r, W, H, 80, "#fff")}`;
      for (let i = 0; i < 7; i++) {
        const x = W * r(), y = H * (0.1 + r() * 0.8), s = m * (0.03 + r() * 0.05);
        const pts = Array.from({ length: 10 }, (_, k) => { const a = (k * Math.PI) / 5 - Math.PI / 2, rr = k % 2 ? s * 0.45 : s; return `${f(x + rr * Math.cos(a))},${f(y + rr * Math.sin(a))}`; }).join(" ");
        body += `<path d="M${f(x - s * 0.3)} ${f(y - s * 0.3)}L${f(x - s * 5)} ${f(y - s * 5)}" stroke="${i % 2 ? c1 : c2}" stroke-width="${f(s * 0.5)}" stroke-linecap="round" opacity=".35"/><polygon points="${pts}" fill="${i % 2 ? c1 : c2}"/>`;
      }
      break;
    }
    case "pixels": {
      const p = m / 24;
      body += `<rect width="${W}" height="${H}" fill="url(#sky)"/>`;
      for (let x = 0; x < W; x += p) for (let y = H * 0.6; y < H; y += p) if (r() > 0.3) body += `<rect x="${f(x)}" y="${f(y)}" width="${f(p)}" height="${f(p)}" fill="${mix(c1, c0, ((y - H * 0.6) / (H * 0.4)) * 0.8 + r() * 0.15)}"/>`;
      const bx = W / 2 - p * 6, by = H * 0.6 - p * 3;
      const ship = ["....XXXX....", "....XXXX....", "XXXXXXXXXXXX", ".XXXXXXXXXX.", "..XXXXXXXX.."];
      ship.forEach((row, j) => [...row].forEach((ch, i) => ch === "X" && (body += `<rect x="${f(bx + i * p)}" y="${f(by + (j - 2) * p)}" width="${f(p)}" height="${f(p)}" fill="${j < 2 ? c2 : "#ffffff"}"/>`)));
      for (let i = 0; i < 4; i++) body += `<rect x="${f(W * r())}" y="${f(H * 0.15 + r() * H * 0.25)}" width="${f(p * 4)}" height="${f(p)}" fill="#fff" opacity=".8"/>`;
      break;
    }
    case "gears": {
      body += `<rect width="${W}" height="${H}" fill="url(#sky)"/>`;
      const gear = (cx, cy, R, col, teeth) => {
        let s = `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(R)}" fill="${col}"/>`;
        for (let k = 0; k < teeth; k++) s += `<rect x="${f(cx - R * 0.14)}" y="${f(cy - R * 1.22)}" width="${f(R * 0.28)}" height="${f(R * 0.3)}" rx="${f(R * 0.05)}" fill="${col}" transform="rotate(${f((k * 360) / teeth)} ${f(cx)} ${f(cy)})"/>`;
        return s + `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(R * 0.35)}" fill="${c0}"/>`;
      };
      body += gear(W * 0.38, H * 0.55, m * 0.26, c1, 12) + gear(W * 0.38 + m * 0.42, H * 0.55 - m * 0.2, m * 0.16, c2, 9) + gear(W * 0.38 - m * 0.05, H * 0.55 + m * 0.42, m * 0.13, mix(c1, c2, 0.5), 8);
      break;
    }
    case "rings": {
      body += `<rect width="${W}" height="${H}" fill="${c0}"/>${stars(r, W, H, 60, c2)}`;
      for (let i = 0; i < 9; i++) body += `<circle cx="${f(W * 0.5)}" cy="${f(H * 0.55)}" r="${f(m * (0.06 + i * 0.05))}" fill="none" stroke="${i % 2 ? c2 : c1}" stroke-width="${f(m / (40 + i * 6))}" opacity="${f(1 - i * 0.09)}" stroke-dasharray="${i % 3 === 2 ? `${f(m / 20)} ${f(m / 40)}` : "none"}"/>`;
      for (let i = 0; i < 5; i++) body += `<line x1="${f(W * r())}" y1="${f(H * r())}" x2="${f(W * r())}" y2="${f(H * r())}" stroke="${c2}" stroke-width="${f(m / 200)}" opacity=".3"/>`;
      break;
    }
    case "moon": {
      body += `<rect width="${W}" height="${H}" fill="url(#sky)"/>${stars(r, W, H, 70, c2, 0.6)}`;
      const cx = W * 0.62, cy = H * 0.36, R = m * 0.24;
      body += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(R)}" fill="${c2}"/>`;
      for (let i = 0; i < 5; i++) body += `<circle cx="${f(cx + (r() - 0.5) * R * 1.2)}" cy="${f(cy + (r() - 0.5) * R * 1.2)}" r="${f(R * (0.08 + r() * 0.1))}" fill="${c1}" opacity=".25"/>`;
      body += `<path d="M${f(W * 0.18)} ${H}V${f(H * 0.55)}h${f(m * 0.03)}V${f(H * 0.45)}h${f(m * 0.012)}V${f(H * 0.55)}h${f(m * 0.03)}V${H}Z" fill="${c0}"/>`;
      body += `<rect y="${f(H * 0.82)}" width="${W}" height="${f(H * 0.18)}" fill="${c0}"/>`;
      const ox = W * 0.42, oy = H * 0.74, o = m * 0.07;
      body += `<ellipse cx="${f(ox)}" cy="${f(oy)}" rx="${f(o)}" ry="${f(o * 1.3)}" fill="${c0}"/><circle cx="${f(ox - o * 0.4)}" cy="${f(oy - o * 0.5)}" r="${f(o * 0.3)}" fill="${c2}"/><circle cx="${f(ox + o * 0.4)}" cy="${f(oy - o * 0.5)}" r="${f(o * 0.3)}" fill="${c2}"/>`;
      body += `<rect x="0" y="${f(oy + o * 1.2)}" width="${W}" height="${f(o * 0.25)}" fill="${c0}"/>`;
      break;
    }
    case "meteor": {
      body += `<rect width="${W}" height="${H}" fill="url(#sky)"/>${stars(r, W, H, 60, "#fff", 0.6)}`;
      defs.push(`<linearGradient id="tail" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c2}" stop-opacity="0"/><stop offset="1" stop-color="${c2}"/></linearGradient>`);
      body += `<path d="M${f(W * 0.05)} ${f(H * 0.05)}L${f(W * 0.66)} ${f(H * 0.38)}L${f(W * 0.6)} ${f(H * 0.46)}Z" fill="url(#tail)"/><circle cx="${f(W * 0.65)}" cy="${f(H * 0.43)}" r="${f(m * 0.05)}" fill="${c2}"/>`;
      for (let i = 0; i < 3; i++) body += `<ellipse cx="${f(W * (0.2 + i * 0.35))}" cy="${f(H * (0.95 - i * 0.03))}" rx="${f(W * 0.45)}" ry="${f(H * (0.22 - i * 0.03))}" fill="${mix(c1, c0, 0.2 + i * 0.3)}"/>`;
      break;
    }
    case "lighthouse": {
      body += `<rect width="${W}" height="${H}" fill="url(#sky)"/>${stars(r, W, H, 50, c2, 0.5)}`;
      const lx = W * 0.4, top = H * 0.32, base = H * 0.78, w = m * 0.07;
      body += `<path d="M${f(lx)} ${f(top + m * 0.03)}L${f(W * 1.1)} ${f(top - H * 0.12)}L${f(W * 1.1)} ${f(top + H * 0.12)}Z" fill="${c2}" opacity=".28"/>`;
      body += `<path d="M${f(lx - w)} ${f(base)}L${f(lx - w * 0.6)} ${f(top + m * 0.06)}H${f(lx + w * 0.6)}L${f(lx + w)} ${f(base)}Z" fill="${c2}"/>`;
      for (let i = 0; i < 3; i++) { const y = top + m * 0.06 + ((base - top) / 3.2) * (i + 0.5); body += `<rect x="${f(lx - w)}" y="${f(y)}" width="${f(w * 2)}" height="${f((base - top) / 9)}" fill="${c1}"/>`; }
      body += `<rect x="${f(lx - w * 0.55)}" y="${f(top)}" width="${f(w * 1.1)}" height="${f(m * 0.06)}" fill="${c2}"/><path d="M${f(lx - w * 0.7)} ${f(top)}L${f(lx)} ${f(top - m * 0.05)}L${f(lx + w * 0.7)} ${f(top)}Z" fill="${c1}"/>`;
      body += `<path d="M0 ${f(base)}Q${f(W * 0.4)} ${f(base - H * 0.05)} ${W} ${f(base + H * 0.02)}V${H}H0Z" fill="${c0}"/>`;
      break;
    }
  }
  return `<defs>${defs.join("")}</defs>${body}`;
}

/** The game's name as a logo: two lines at most, bold, a dark outline so it reads on any picture. */
export function lineCount(g) { const w = g.name.split(" "); return w.length > 1 && g.name.length > 11 ? 2 : 1; }
function title(g, W, H, size, x, y, anchor = "middle", fit = 0.92) {
  const words = g.name.toUpperCase().split(" ");
  const lines = words.length > 1 && g.name.length > 11 ? [words.slice(0, Math.ceil(words.length / 2)).join(" "), words.slice(Math.ceil(words.length / 2)).join(" ")] : [words.join(" ")];
  const fs_ = Math.min(size, (W * fit) / (Math.max(...lines.map((l) => l.length)) * 0.6));
  return `<g font-family="Bahnschrift, 'Segoe UI', sans-serif" font-weight="700" font-size="${f(fs_)}" text-anchor="${anchor}" letter-spacing="${f(fs_ * 0.02)}" style="font-stretch:condensed">${lines
    .map((l, i) => `<text x="${f(x)}" y="${f(y + i * fs_ * 0.98)}" fill="#ffffff" stroke="${g.ink ?? g.c[0]}" stroke-width="${f(fs_ * 0.12)}" paint-order="stroke" stroke-linejoin="round">${l.replace("&", "&amp;")}</text>`)
    .join("")}</g>`;
}

const KINDS = {
  cover: { W: 600, H: 900, svg: (g, W, H) => scene(g, W, H) + title(g, W, H, 92, W / 2, 168, "middle", 0.74) },
  hero: { W: 1920, H: 620, svg: (g, W, H) => scene(g, W, H) },
  header: { W: 920, H: 430, svg: (g, W, H) => scene(g, W, H) + title(g, W, H, 84, W / 2, H * 0.36) },
  logo: { W: 1000, H: 360, h: (g) => (lineCount(g) === 2 ? 330 : 182), svg: (g, W, H) => title(g, W, H, 150, 20, 140, "start"), clear: true },
};

const profile = path.join(WORK, "art-profile");
fs.rmSync(profile, { recursive: true, force: true });
const edge = spawn("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", ["--headless=new", "--remote-debugging-port=9334", `--user-data-dir=${profile}`, "--hide-scrollbars", "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch("http://127.0.0.1:9334/json/list")).json(); if (targets.some((t) => t.type === "page")) break; } catch {}
  await sleep(200);
}
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const waiting = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; waiting.set(i, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result))); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Page.enable");

for (const g of GAMES.filter((x) => !only || x.key === only)) {
  for (const [kind, k0] of Object.entries(KINDS)) {
    const k = { ...k0, H: k0.h ? k0.h(g) : k0.H };
    const file = path.join(WORK, "art-tmp.html");
    fs.writeFileSync(file, `<!doctype html><html><body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${k.W}" height="${k.H}" viewBox="0 0 ${k.W} ${k.H}">${k.svg(g, k.W, k.H)}</svg></body></html>`);
    await send("Emulation.setDeviceMetricsOverride", { width: k.W, height: k.H, deviceScaleFactor: 1, mobile: false });
    await send("Emulation.setDefaultBackgroundColorOverride", k.clear ? { color: { r: 0, g: 0, b: 0, a: 0 } } : {});
    await send("Page.navigate", { url: "file:///" + file.replace(/\\/g, "/") });
    await sleep(250);
    const { data } = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: k.W, height: k.H, scale: 1 } });
    fs.writeFileSync(path.join(OUT, `${g.key}-${kind}.png`), Buffer.from(data, "base64"));
  }
  console.log("✓", g.name);
}
ws.close();
edge.kill();
process.exit(0);
