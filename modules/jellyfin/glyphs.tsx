// EdgeFin's own drawings: its mark (a jellyfish whose bell is the play button, not Jellyfin's logo) and the player's glyphs the interface
// does not have. 24 px grid, 1.8 stroke, round caps, currentColor.
import type { ComponentChildren } from "preact";

const Svg = ({ children }: { children: ComponentChildren }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {children}
  </svg>
);

/** The same shapes as icon.svg. */
const BELL = "M109.25 60C109.25 65.5 106.25 69.5 100.75 73C86.25 82.5 72.25 90.5 59.25 96.5C51.25 100 44.75 94.5 46.75 86.5Q52.25 60 46.75 33.5C44.75 25.5 51.25 20 59.25 23.5C72.25 29.5 86.25 37.5 100.75 47C106.25 50.5 109.25 54.5 109.25 60Z";
const TAILS = "M37.25 36C30.25 36 29.25 41 22.25 41M39.25 57.5C29.25 57.5 25.25 62.5 15.25 62.5M37.25 79C30.25 79 29.25 84 22.25 84";

const Jelly = () => (
  <>
    <path d={BELL} />
    <path d={TAILS} fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" />
  </>
);

/** One colour, for the dock and home: the jellyfish over its shadow. */
export const EdgeFinIcon = () => (
  <svg viewBox="4 6.5 112 112" fill="currentColor" aria-hidden="true">
    <g opacity=".35" transform="translate(0 5)">
      <Jelly />
    </g>
    <Jelly />
  </svg>
);

const Around = ({ back, text }: { back?: boolean; text: string }) => (
  <Svg>
    <path d={back ? "M5.2 7.5A8.3 8.3 0 1 1 3.7 12" : "M18.8 7.5A8.3 8.3 0 1 0 20.3 12"} />
    <path d={back ? "M5 3.5v4.2h4.2" : "M19 3.5v4.2h-4.2"} />
    <text x="12" y="15.2" text-anchor="middle" font-size="8.5" font-weight="600" fill="currentColor" stroke="none">
      {text}
    </text>
  </Svg>
);
export const Back10Icon = () => <Around back text="10" />;
export const Ahead30Icon = () => <Around text="30" />;

export const StopIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="6" y="6" width="12" height="12" rx="2" />
  </svg>
);

/** Past the opening: a play mark against a wall. */
export const SkipIcon = () => (
  <Svg>
    <path d="M5 6.5v11l8-5.5Z" fill="currentColor" />
    <path d="M12.5 6.5v11l5.5-4M19.5 5.5v13" />
  </Svg>
);

export const TvIcon = () => (
  <Svg>
    <rect x="3" y="4.5" width="18" height="12.5" rx="2" />
    <path d="M8.5 20.5h7" />
  </Svg>
);

export const HeartIcon = ({ filled }: { filled?: boolean }) => (
  <Svg>
    <path d="M12 19.5C7 16 3.8 13 3.8 9.4A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 8.2 1.8c0 3.6-3.2 6.6-8.2 10.1Z" fill={filled ? "currentColor" : "none"} />
  </Svg>
);
