/**
 * CockpitSwap's one-color mark (currentColor), for its dock button and home card: two Xeneon-shaped screens trading
 * places, the second one see-through. The full-color icon (icon.svg) is the one the Edges app and the Store show.
 */
export const CockpitSwapIcon = () => (
  <svg viewBox="0 0 120 120" fill="currentColor" aria-hidden="true">
    <rect x="22" y="29" width="66" height="22" rx="7" />
    <rect x="32" y="69" width="66" height="22" rx="7" fill-opacity=".4" />
    <g fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round">
      <path d="M94 40Q104 40 104 50V56" />
      <path d="M26 80Q16 80 16 70V64" />
    </g>
    <path d="M97 55H111L104 66Z" />
    <path d="M9 65H23L16 54Z" />
  </svg>
);
