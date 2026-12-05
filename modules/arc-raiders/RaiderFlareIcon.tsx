/**
 * RaiderFlare's one-color mark (currentColor), for its dock button and home card: the flare shot up from the
 * ground, its dotted trail, its glow and the light it casts below. The glow is drawn in see-through layers of
 * the same color, so it works on any background. The full-color icon (icon.svg in the manifest) is the one
 * the Edges app and the Store show.
 */
export const RaiderFlareIcon = () => (
  <svg viewBox="12 6 104 104" fill="currentColor" aria-hidden="true">
    <ellipse cx="76" cy="100" rx="30" ry="5.5" fill-opacity=".35" />
    <path
      d="M22 96C28 72 44 52 66 43"
      fill="none"
      stroke="currentColor"
      stroke-width="8"
      stroke-linecap="round"
      stroke-dasharray="1 12"
    />
    <circle cx="76" cy="40" r="31" fill-opacity=".2" />
    <circle cx="76" cy="40" r="20" fill-opacity=".4" />
    <circle cx="76" cy="40" r="10.5" />
  </svg>
);
