import type { ComponentChildren } from "preact";
import { useId } from "preact/hooks";

/**
 * Icons of the built-in modules, in the Store Edges' style (modules/<id>/icon.svg), two ways from the same shapes:
 * - art: full color, for tiles (the Edges app, the Store): a flat tile of the module's own color, a dark object
 *   with a hard shadow under it, and one bright color on the object;
 * - mono: one color (currentColor), for the dock and the home cards, like EdgeCord's and EdgeStart's: the object,
 *   its shadow see-through under it, the bright detail cut out of it. Each mono viewBox frames its object so every
 *   icon reads at the same size in the dock.
 */
const INK = "#151A2C";

interface Shape {
  /** The object (fill and stroke come from its group). */
  body: ComponentChildren;
  /** The bright detail, in the art's light color. */
  detail: (color: string) => ComponentChildren;
  /** The detail as black shapes, cut out of the mono object. */
  cut: ComponentChildren;
  /** Drawn after the object in the mono icon, see-through (what the art paints in the tile's shade). */
  faint?: ComponentChildren;
  viewBox: string;
}

function Tile({ bg, shade, light, shape }: { bg: string; shade: string; light: string; shape: Shape }) {
  return (
    <svg class="pkg-icon" viewBox="0 0 120 120" aria-hidden="true">
      <rect width="120" height="120" rx="26" fill={bg} />
      <g fill={shade} stroke={shade} transform="translate(0 5)">
        {shape.body}
      </g>
      <g fill={INK} stroke={INK}>
        {shape.body}
      </g>
      {shape.detail(light)}
    </svg>
  );
}

function Mono({ shape }: { shape: Shape }) {
  const id = `bi-${useId()}`;
  return (
    <svg viewBox={shape.viewBox} fill="currentColor" stroke="currentColor" aria-hidden="true">
      <defs>
        <mask id={id}>
          <rect x="-20" y="-20" width="160" height="160" fill="#fff" stroke="none" />
          <g fill="#000" stroke="#000">
            {shape.cut}
          </g>
        </mask>
      </defs>
      <g opacity=".35" transform="translate(0 5)">
        {shape.body}
      </g>
      <g mask={`url(#${id})`}>{shape.body}</g>
      {shape.faint && <g opacity=".35">{shape.faint}</g>}
    </svg>
  );
}

/** Home: a house with its door lit. */
const DOOR = <rect x="51" y="68" width="18" height="28" rx="4" stroke="none" />;
const HOME: Shape = {
  body: <path d="M60 26 96 55v37H24V55Z" stroke-width="8" stroke-linejoin="round" />,
  detail: (c) => <g fill={c}>{DOOR}</g>,
  cut: DOOR,
  viewBox: "6.5 7.5 107 107",
};

/** Edges: the Raidtech Edge mark (the E and its dot), the dot lit. */
const EDGES: Shape = {
  body: <path d="M78 27H29v66h49M29 60h24" fill="none" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />,
  detail: (c) => <circle cx="84" cy="60" r="13" fill={c} />,
  cut: null,
  faint: null,
  viewBox: "10 11 101 101",
};

/** Apps: four app tiles, one of them lit. */
const APPS: Shape = {
  body: (
    <>
      <rect x="22" y="20" width="34" height="34" rx="10" stroke="none" />
      <rect x="64" y="20" width="34" height="34" rx="10" stroke="none" />
      <rect x="22" y="62" width="34" height="34" rx="10" stroke="none" />
      <rect x="64" y="62" width="34" height="34" rx="10" stroke="none" />
    </>
  ),
  detail: (c) => <rect x="64" y="20" width="34" height="34" rx="10" fill={c} />,
  cut: <rect x="71" y="27" width="20" height="20" rx="4" stroke="none" />,
  viewBox: "6 6.5 108 108",
};

/** Media: a screen with the play button, the progress bar under it. */
const PLAY = <path d="M53 38v24l20-12Z" stroke-width="3" stroke-linejoin="round" />;
const MEDIA: Shape = {
  body: (
    <>
      <rect x="18" y="22" width="84" height="56" rx="12" stroke="none" />
      <rect x="36" y="88" width="48" height="8" rx="4" stroke="none" />
    </>
  ),
  detail: (c) => (
    <>
      <g fill={c} stroke={c}>
        {PLAY}
      </g>
      <rect x="36" y="88" width="26" height="8" rx="4" fill={c} />
    </>
  ),
  cut: (
    <>
      {PLAY}
      <rect x="60" y="86" width="30" height="12" stroke="none" />
    </>
  ),
  viewBox: "4 5 112 112",
};

/** System: a screen with the activity line. */
const PULSE = (
  <>
    <path d="M30 60h14l7-15 13 30 7-15h19" fill="none" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx="91" cy="36" r="3.5" stroke="none" />
  </>
);
const SYSTEM: Shape = {
  body: <rect x="18" y="26" width="84" height="64" rx="12" stroke="none" />,
  detail: (c) => (
    <g fill={c} stroke={c}>
      {PULSE}
    </g>
  ),
  cut: PULSE,
  viewBox: "4 4.5 112 112",
};

/** Store: a shopping bag with the download arrow on it. */
const ARROW = <path d="M60 56v22M50 69l10 10 10-10" fill="none" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" />;
const STORE: Shape = {
  body: (
    <>
      <path d="M45 44v-6a15 15 0 0 1 30 0v6" fill="none" stroke-width="7" stroke-linecap="round" />
      <rect x="24" y="42" width="72" height="56" rx="12" stroke="none" />
    </>
  ),
  detail: (c) => <g stroke={c}>{ARROW}</g>,
  cut: ARROW,
  viewBox: "8 9 104 104",
};

export const HomeArt = () => <Tile bg="#3E7BE0" shade="#2A55A0" light="#A9CBFF" shape={HOME} />;
export const EdgesArt = () => <Tile bg="#6E56E8" shade="#4A37A8" light="#CFC4FF" shape={EDGES} />;
export const AppsArt = () => <Tile bg="#EE7A45" shade="#A8502A" light="#FFC7A6" shape={APPS} />;
export const MediaArt = () => <Tile bg="#D9467A" shade="#9C2C55" light="#F59BBC" shape={MEDIA} />;
export const SystemArt = () => <Tile bg="#1FA88F" shade="#12705F" light="#8FF0D2" shape={SYSTEM} />;
export const StoreArt = () => <Tile bg="#45A866" shade="#2D7445" light="#BDF2CC" shape={STORE} />;

export const HomeMono = () => <Mono shape={HOME} />;
export const EdgesMono = () => (
  <Mono
    shape={{
      ...EDGES,
body: (
        <>
          {EDGES.body}
          <circle cx="84" cy="60" r="13" stroke="none" />
        </>
      ),
    }}
  />
);
export const AppsMono = () => <Mono shape={APPS} />;
export const MediaMono = () => <Mono shape={{ ...MEDIA, faint: <rect x="36" y="88" width="48" height="8" rx="4" stroke="none" /> }} />;
export const SystemMono = () => <Mono shape={SYSTEM} />;
export const StoreMono = () => <Mono shape={STORE} />;
