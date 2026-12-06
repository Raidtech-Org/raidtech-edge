// One still drawing per view for the Settings page: the Xeneon lying (32:9), EdgePlay's colours, drawn shapes only
// (never the user's covers), just enough to recognise the layout.
import type { JSX } from "preact";
import type { ViewId } from "./types.ts";

const PANEL = "#1c2430";
const DEEP = "#0d1117";
const LINE = "#eef2f6";
const MUTED = "#5d6878";
const BRASS = "#f4b63f";
/** Cover tints (like the letter tiles). */
const TINTS = ["#2b6e8f", "#8f4b2b", "#5b3f8f", "#2f7d5b", "#8f2b4f", "#6b7b2b", "#2b4f8f"];
const tintAt = (i: number) => TINTS[i % TINTS.length];

const Cover = ({ x, y, w, h, i }: { x: number; y: number; w: number; h: number; i: number }) => (
  <rect x={x} y={y} width={w} height={h} rx={Math.min(w, h) * 0.12} fill={tintAt(i)} />
);
const Pill = ({ x, y, w, h = 10, fill = BRASS }: { x: number; y: number; w: number; h?: number; fill?: string }) => (
  <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={fill} />
);
const Bar = ({ x, y, w, h = 4, fill = LINE }: { x: number; y: number; w: number; h?: number; fill?: string }) => (
  <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={fill} />
);

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** À la une: a big panel (title, Play) and small covers beside it. */
const Featured = () => (
  <>
    <defs>
      <linearGradient id="ep-ill-fade" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color={DEEP} stop-opacity={0.85} />
        <stop offset="0.7" stop-color={DEEP} stop-opacity={0.1} />
      </linearGradient>
    </defs>
    <rect x={8} y={8} width={150} height={74} rx={8} fill={tintAt(0)} />
    <rect x={8} y={8} width={150} height={74} rx={8} fill="url(#ep-ill-fade)" />
    <Bar x={20} y={22} w={64} h={8} />
    <Bar x={20} y={36} w={40} fill={MUTED} />
    <Pill x={20} y={60} w={44} h={12} />
    {range(4).map((i) => (
      <Cover key={i} x={170 + i * 37} y={20} w={31} h={47} i={i + 1} />
    ))}
  </>
);

/** Grille complète: two rows of wide banners. */
const Grid = () => (
  <>
    {range(8).map((i) => (
      <Cover key={i} x={8 + (i % 4) * 77} y={i < 4 ? 8 : 48} w={72} h={34} i={i} />
    ))}
  </>
);

/** Étagère: a row of portrait covers (the last one cut: it scrolls). */
const Shelf = () => (
  <>
    {range(6).map((i) => (
      <Cover key={i} x={8 + i * 55} y={8} w={49} h={74} i={i} />
    ))}
  </>
);

/** Carrousel: the middle cover big with Play under it, smaller ones on each side. */
const Carousel = () => (
  <>
    <Cover x={58} y={21} w={27} h={40} i={4} />
    <Cover x={235} y={21} w={27} h={40} i={5} />
    <Cover x={94} y={13} w={36} h={54} i={2} />
    <Cover x={190} y={13} w={36} h={54} i={3} />
    <Cover x={138} y={4} w={44} h={66} i={0} />
    <Pill x={138} y={75} w={44} h={11} />
  </>
);

/** Liste: lines with a thumb, two text lines and a Play button, two columns. */
const List = () => (
  <>
    {range(6).map((i) => {
      const x = i < 3 ? 8 : 164;
      const y = 8 + (i % 3) * 27;
      return (
        <g key={i}>
          <rect x={x} y={y} width={148} height={22} rx={5} fill={PANEL} />
          <Cover x={x + 4} y={y + 3} w={11} h={16} i={i} />
          <Bar x={x + 21} y={y + 6} w={58} />
          <Bar x={x + 21} y={y + 13} w={34} h={3} fill={MUTED} />
          <Pill x={x + 118} y={y + 6} w={24} />
        </g>
      );
    })}
  </>
);

/** A cartridge: a notched shell with its cover as the label. */
const Cart = ({ x, y, w, h, i }: { x: number; y: number; w: number; h: number; i: number }) => (
  <g>
    <path d={`M${x} ${y + 3}q0 -3 3 -3h${w - 12}l6 6v${h - 6}q0 3 -3 3h${-(w - 6)}q-3 0 -3 -3z`} fill="#3a4454" />
    <rect x={x + 4} y={y + 8} width={w - 8} height={h - 14} rx={2} fill={tintAt(i)} />
  </g>
);

/** Cartouches: a rack of cartridges, one in the console's slot, Play and Sheet on the console. */
const Cartridges = () => (
  <>
    {range(4).map((i) => (
      <Cart key={i} x={8 + i * 40} y={22} w={34} h={50} i={i + 1} />
    ))}
    <Cart x={234} y={2} w={36} h={34} i={0} />
    <rect x={186} y={30} width={126} height={54} rx={10} fill={PANEL} />
    <rect x={226} y={26} width={52} height={8} rx={2} fill={DEEP} />
    <Pill x={204} y={62} w={44} h={12} />
    <Pill x={256} y={62} w={40} h={12} fill="#3a4454" />
  </>
);

/** Lever de soleil: name and Play at the top, the selected game rising as a big half-sun, the others small on the horizon. */
const Horizon = () => (
  <>
    <defs>
      <linearGradient id="ep-ill-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color={DEEP} />
        <stop offset="1" stop-color="#7a3d1c" />
      </linearGradient>
    </defs>
    <rect width={320} height={70} fill="url(#ep-ill-sky)" />
    <path d="M118 70A42 42 0 0 1 202 70Z" fill={tintAt(0)} stroke={BRASS} stroke-width={2} />
    {[-3, -2, -1, 1, 2, 3].map((k, i) => {
      const x = 160 + Math.sign(k) * (58 + (Math.abs(k) - 1) * 32);
      return (
        <g key={k}>
          <path d={`M${x - 12} 70A12 12 0 0 1 ${x + 12} 70Z`} fill={tintAt(i + 1)} />
          <Bar x={x - 10} y={77} w={20} h={3} fill={MUTED} />
        </g>
      );
    })}
    <rect y={70} width={320} height={1.5} fill={BRASS} fill-opacity={0.7} />
    <Bar x={136} y={6} w={48} h={6} />
    <Pill x={142} y={16} w={36} h={9} />
  </>
);
/** Lunes: the selected game in the centre (with its progress ring), the others on one elliptical orbit. */
const Moons = () => (
  <>
    <ellipse cx={160} cy={45} rx={124} ry={34} fill="none" stroke={MUTED} stroke-width={1} />
    {range(10).map((i) => {
      const a = (i / 10) * Math.PI * 2 + Math.PI / 10;
      return <circle key={i} cx={160 + 124 * Math.cos(a)} cy={45 + 34 * Math.sin(a)} r={7} fill={tintAt(i + 1)} />;
    })}
    <circle cx={160} cy={45} r={24} fill="none" stroke={PANEL} stroke-width={3} />
    <path d="M160 21A24 24 0 0 1 182.8 52.4" fill="none" stroke={BRASS} stroke-width={3} stroke-linecap="round" />
    <circle cx={160} cy={45} r={19} fill={tintAt(0)} />
  </>
);

const ART: Record<ViewId, () => JSX.Element> = {
  featured: Featured,
  grid: Grid,
  shelf: Shelf,
  carousel: Carousel,
  list: List,
  cartridges: Cartridges,
  horizon: Horizon,
  moons: Moons,
};

/** The drawing of a view (decorative: the card names it). */
export function ViewArt({ id }: { id: ViewId }) {
  const Art = ART[id];
  return (
    <svg class="ep-art" viewBox="0 0 320 90" aria-hidden="true" focusable="false">
      <rect width={320} height={90} fill={DEEP} />
      <Art />
    </svg>
  );
}
