/**
 * EdgePlay's one-color mark (currentColor), for its dock button and home card: a gamepad's directional cross with
 * its four arrows cut out, over its own shadow drawn see-through in the same color, so it works on any background.
 * The full-color icon (icon.svg in the manifest) is the one the Edges app and the Store show.
 */
export const EdgePlayIcon = () => (
  <svg viewBox="13 15.5 94 94" fill="currentColor" aria-hidden="true">
    <path
      fill-opacity=".35"
      transform="translate(0 5)"
      d="M52 18H68Q74 18 74 24V46H96Q102 46 102 52V68Q102 74 96 74H74V96Q74 102 68 102H52Q46 102 46 96V74H24Q18 74 18 68V52Q18 46 24 46H46V24Q46 18 52 18Z"
    />
    <path
      fill-rule="evenodd"
      d="M52 18H68Q74 18 74 24V46H96Q102 46 102 52V68Q102 74 96 74H74V96Q74 102 68 102H52Q46 102 46 96V74H24Q18 74 18 68V52Q18 46 24 46H46V24Q46 18 52 18ZM60 27L54 36H66ZM60 93L54 84H66ZM27 60L36 54V66ZM93 60L84 54V66Z"
    />
  </svg>
);
