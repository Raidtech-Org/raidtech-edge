import type { ComponentChildren } from "preact";

/**
 * Full-color icons of the built-in modules, in the Store Edges' style (modules/<id>/icon.svg): a flat tile of the
 * module's own color, a dark object with a hard shadow under it, and one bright color on the object. Shown where
 * a module gets a tile (the Edges app, the Store); the dock and the home cards keep the line icons.
 */
const INK = "#151A2C";

function Tile({ bg, shade, body, children }: { bg: string; shade: string; body: ComponentChildren; children?: ComponentChildren }) {
  return (
    <svg class="pkg-icon" viewBox="0 0 120 120" aria-hidden="true">
      <rect width="120" height="120" rx="26" fill={bg} />
      <g fill={shade} stroke={shade} transform="translate(0 5)">
        {body}
      </g>
      <g fill={INK} stroke={INK}>
        {body}
      </g>
      {children}
    </svg>
  );
}

/** Home: a house with its door lit. */
export const HomeArt = () => (
  <Tile bg="#3E7BE0" shade="#2A55A0" body={<path d="M60 26 96 55v37H24V55Z" stroke-width="8" stroke-linejoin="round" />}>
    <rect x="51" y="68" width="18" height="28" rx="4" fill="#A9CBFF" />
  </Tile>
);

/** Edges: the Raidtech Edge mark (the E and its dot, as in the dock's icon), the dot lit. */
export const EdgesArt = () => (
  <Tile
    bg="#6E56E8"
    shade="#4A37A8"
    body={<path d="M78 27H29v66h49M29 60h24" fill="none" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />}
  >
    <circle cx="84" cy="60" r="13" fill="#CFC4FF" />
  </Tile>
);

/** Store: a shopping bag with the download arrow on it. */
export const StoreArt = () => (
  <Tile
    bg="#45A866"
    shade="#2D7445"
    body={
      <>
        <path d="M45 44v-6a15 15 0 0 1 30 0v6" fill="none" stroke-width="7" stroke-linecap="round" />
        <rect x="24" y="42" width="72" height="56" rx="12" stroke="none" />
      </>
    }
  >
    <path d="M60 56v22M50 69l10 10 10-10" fill="none" stroke="#BDF2CC" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" />
  </Tile>
);

/** Apps: four app tiles, one of them lit. */
export const AppsArt = () => (
  <Tile
    bg="#EE7A45"
    shade="#A8502A"
    body={
      <>
        <rect x="22" y="20" width="34" height="34" rx="10" stroke="none" />
        <rect x="64" y="20" width="34" height="34" rx="10" stroke="none" />
        <rect x="22" y="62" width="34" height="34" rx="10" stroke="none" />
        <rect x="64" y="62" width="34" height="34" rx="10" stroke="none" />
      </>
    }
  >
    <rect x="64" y="20" width="34" height="34" rx="10" fill="#FFC7A6" />
  </Tile>
);

/** Media: a screen with the play button, the progress bar under it. */
export const MediaArt = () => (
  <Tile
    bg="#D9467A"
    shade="#9C2C55"
    body={
      <>
        <rect x="18" y="22" width="84" height="56" rx="12" stroke="none" />
        <rect x="36" y="88" width="48" height="8" rx="4" stroke="none" />
      </>
    }
  >
    <path d="M53 38v24l20-12Z" fill="#F59BBC" stroke="#F59BBC" stroke-width="3" stroke-linejoin="round" />
    <rect x="36" y="88" width="26" height="8" rx="4" fill="#F59BBC" />
  </Tile>
);

/** System: a screen with the activity line. */
export const SystemArt = () => (
  <Tile bg="#1FA88F" shade="#12705F" body={<rect x="18" y="26" width="84" height="64" rx="12" stroke="none" />}>
    <path d="M30 60h14l7-15 13 30 7-15h19" fill="none" stroke="#8FF0D2" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx="91" cy="36" r="3.5" fill="#8FF0D2" />
  </Tile>
);
