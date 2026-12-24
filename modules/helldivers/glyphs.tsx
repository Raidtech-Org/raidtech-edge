// DiverLink's own drawings (no game art): the factions, the island's pop-up kinds, the mark. 24 px grid, 1.8 stroke,
// round caps, currentColor, like the interface's icons.
import type { Faction, HdAlert } from "./types.ts";

const S = { fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round" } as const;

/** A faction: a globe (Super Earth), a bug (Terminids), a visor (Automatons), an eye in a triangle (Illuminate). */
export function FactionGlyph({ f }: { f: Faction }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...S}>
      {f === 1 ? (
        <>
          <circle cx="12" cy="12" r="8" />
          <path d="M4 12h16M12 4c2.5 2.2 3.6 5 3.6 8s-1.1 5.8-3.6 8c-2.5-2.2-3.6-5-3.6-8s1.1-5.8 3.6-8z" />
        </>
      ) : f === 2 ? (
        <>
          <path d="M12 6.5c2.6 0 4 2.4 4 5.5s-1.4 6.5-4 6.5-4-3.4-4-6.5 1.4-5.5 4-5.5z" />
          <path d="M10 4.5 12 6.5 14 4.5M8.3 10 4.5 8M8 13H4M8.5 16l-3.5 2.5M15.7 10l3.8-2M16 13h4M15.5 16l3.5 2.5" />
        </>
      ) : f === 3 ? (
        <>
          <path d="M6.5 5h11a2 2 0 0 1 2 2v7.5L15.5 19h-7l-4-4.5V7a2 2 0 0 1 2-2z" />
          <path d="M8 10.5h8M10 15h4" />
        </>
      ) : (
        <>
          <path d="M12 3.8 20.5 19H3.5z" />
          <path d="M8.2 14c1.1-1.5 2.4-2.2 3.8-2.2s2.7.7 3.8 2.2c-1.1 1.5-2.4 2.2-3.8 2.2S9.3 15.5 8.2 14z" />
        </>
      )}
    </svg>
  );
}

/** A pop-up's kind: an order (a flag), a defense (a shield), held (a shield ticked), lost (a shield broken), liberated (a flag on a planet). */
export function AlertGlyph({ kind }: { kind: HdAlert["kind"] }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...S}>
      {kind === "order" ? (
        <path d="M6 21V4M6 4.5h11l-2.5 4 2.5 4H6" />
      ) : kind === "liberated" ? (
        <>
          <path d="M9 13V3.5M9 4h8l-2 3 2 3H9" />
          <path d="M3.5 20.5c1.8-3.6 4.8-5.5 8.5-5.5s6.7 1.9 8.5 5.5" />
        </>
      ) : (
        <>
          <path d="M12 3.5 19 6v5.5c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6z" />
          {kind === "held" && <path d="m8.8 12 2.3 2.3 4.2-4.6" />}
          {kind === "lost" && <path d="m12.8 7-2.3 4.2h3l-2.3 4.3" />}
          {kind === "defense" && <path d="M12 8v4.5M12 15.6v.1" />}
        </>
      )}
    </svg>
  );
}

/** The medal of a reward. */
export const MedalGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...S}>
    <path d="M8 3.5h8l-2 5.5h-4z" />
    <circle cx="12" cy="15" r="5.5" />
    <path d="m12 12.3.9 1.8 2 .3-1.4 1.4.3 2-1.8-.9-1.8.9.3-2-1.4-1.4 2-.3z" />
  </svg>
);

/** People (the Helldivers deployed). */
export const DiversGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...S}>
    <circle cx="9" cy="8.5" r="3.2" />
    <path d="M3.5 19.5c.6-3.3 2.7-5.2 5.5-5.2s4.9 1.9 5.5 5.2M15.5 5.6a3.2 3.2 0 0 1 0 6.1M17.5 14.6c1.6.7 2.6 2.4 3 4.9" />
  </svg>
);

/** The Major Order's mark: a target (a ring around a dot). */
export const TargetGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...S}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" />
  </svg>
);

export const ClockGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...S}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);

/**
 * DiverLink's one-color mark (currentColor), for its dock button and home card: a drop pod falling on a planet, over
 * their own shadow drawn see-through, the pod's window cut out. The full-color icon (icon.svg, the same shapes) is the
 * one the Edges app and the Store show.
 */
export const DiverLinkIcon = () => (
  <svg viewBox="1.5 4 117 117" fill="currentColor" aria-hidden="true">
    <g fill-opacity=".35" transform="translate(0 5)">
      <path d={PLANET} />
      <path transform={POD_AT} d={POD} />
    </g>
    <path d={TRAIL} fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-opacity=".45" />
    <path d={PLANET} />
    <path transform={POD_AT} fill-rule="evenodd" d={`${POD}${WINDOW}`} />
  </svg>
);

/** The planet. */
const PLANET = "M46 50A28 28 0 1 1 45.99 50Z";
/** The pod: a capsule around (0, 0), nose down; placed by POD_AT, falling toward the planet. */
const POD = "M0 -19Q9 -19 10 -8L10 8Q10 14 4 18L0 21L-4 18Q-10 14 -10 8L-10 -8Q-9 -19 0 -19Z";
const POD_AT = "translate(82 36) rotate(40) scale(.9)";
/** Its window (cut out of the pod; the bright detail of icon.svg). */
const WINDOW = "M-4 -8Q-4 -12 0 -12Q4 -12 4 -8V-3Q4 0 1 0H-1Q-4 0 -4 -3Z";
/** The streaks behind it. */
const TRAIL = "M95 19 102 11M87 15 91 10M101 27 105 22";