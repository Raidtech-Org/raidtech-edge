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

/** A cartridge: a dark shell, grip ridges on top, its cover as the label, gold contacts at the bottom. */
const Cart = ({ x, y, w, h, i }: { x: number; y: number; w: number; h: number; i: number }) => (
  <g>
    <rect x={x} y={y} width={w} height={h} rx={2.5} fill="#2d3140" />
    <rect x={x} y={y} width={w} height={3} rx={1.5} fill="#3a4050" />
    <rect x={x + 2.5} y={y + 5} width={w - 5} height={h - 12} rx={1.5} fill={tintAt(i)} />
    <rect x={x + w * 0.25} y={y + h - 3.5} width={w * 0.5} height={1.5} fill="#d9a93f" />
  </g>
);

/**
 * Cartouches: two rows of cartridges (one place empty: that one is in the console), and the gray console on the
 * right with the cartridge sticking out of its slot, the two silver keys with their lamps, and the screen.
 */
const Cartridges = () => (
  <>
    {range(12).map((i) =>
      i === 2 ? (
        <rect key={i} x={8.5 + 2 * 29} y={6.5} width={24} height={37} rx={2.5} fill="none" stroke={MUTED} stroke-width={1} stroke-dasharray="3 2" />
      ) : (
        <Cart key={i} x={8 + (i % 6) * 29} y={i < 6 ? 6 : 47} w={25} h={38} i={i + 1} />
      ),
    )}
    {/* the cartridge in the slot, its lower part behind the console */}
    <Cart x={235} y={3} w={26} h={40} i={0} />
    <rect x={186} y={34} width={126} height={52} rx={3} fill="#bdbab3" stroke="#3a3a3a" stroke-width={2} />
    <rect x={230} y={35} width={36} height={2.5} fill="#1c1c1c" />
    <circle cx={304} cy={40.5} r={1.6} fill="#ff3b30" />
    <rect x={187} y={78} width={124} height={3.5} fill="#2b2b2b" />
    {[0, 1].map((k) => (
      <g key={k}>
        <rect x={192} y={42 + k * 17} width={30} height={13} rx={1} fill="#cfd2d6" />
        <rect x={192} y={53 + k * 17} width={30} height={2} fill="#7d8188" />
        <circle cx={197} cy={48.5 + k * 17} r={1.6} fill={k ? "#3cff6b" : "#ff9a2e"} />
        <Bar x={201} y={47.5 + k * 17} w={15} h={2} fill="#333" />
      </g>
    ))}
    <rect x={228} y={41} width={78} height={34} rx={2} fill="#3a3a3a" />
    <rect x={231} y={44} width={72} height={28} rx={1} fill={tintAt(0)} />
    {/* scanlines and the glass glare */}
    {range(9).map((k) => (
      <rect key={k} x={231} y={45.5 + k * 3} width={72} height={0.8} fill={DEEP} fill-opacity={0.35} />
    ))}
    <path d="M262 44h10l-14 28h-10z" fill="#fff" fill-opacity={0.12} />
    <Bar x={235} y={62} w={30} h={3} />
    <Bar x={235} y={67} w={18} h={2} fill="#c9d3df" />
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
