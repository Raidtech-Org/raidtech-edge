/**
 * RaiderFlare's one-color mark (currentColor), for its dock button and home card: the flare shot up from the ground,
 * its trail of dots, its halo and the light it casts below, over their own shadow drawn see-through. It is the
 * small-size drawing: three bigger dots instead of four. The full-color icon (icon.svg in the manifest) is the one the
 * Edges app and the Store show.
 */
export const RaiderFlareIcon = () => (
  <svg viewBox="13 11.5 94 94" fill="currentColor" aria-hidden="true">
    <path fill-opacity=".35" d="M13.5 94A5.5 5.5 0 0 0 24.5 94V99A5.5 5.5 0 0 1 13.5 99ZM20.3 72.2A6.5 6.5 0 0 0 33.3 72.2V77.2A6.5 6.5 0 0 1 20.3 77.2ZM37.5 55A7.5 7.5 0 0 0 52.5 55V60A7.5 7.5 0 0 1 37.5 60ZM53 39A26 26 0 0 0 105 39V44A26 26 0 0 1 53 44ZM50 92A28 7 0 0 0 106 92V97A28 7 0 0 1 50 97Z" />
    <path fill-opacity=".5" fill-rule="evenodd" d="M59 39a20 20 0 1 0 40 0a20 20 0 1 0 -40 0ZM64 39a15 15 0 1 0 30 0a15 15 0 1 0 -30 0Z" />
    <path fill-rule="evenodd" d="M13.5 94a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0ZM20.3 72.2a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0ZM37.5 55a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0 -15 0ZM53 39a26 26 0 1 0 52 0a26 26 0 1 0 -52 0ZM59 39a20 20 0 1 0 40 0a20 20 0 1 0 -40 0ZM64 39a15 15 0 1 0 30 0a15 15 0 1 0 -30 0ZM70 39a9 9 0 1 0 18 0a9 9 0 1 0 -18 0Z" />
    <ellipse cx="78" cy="92" rx="28" ry="7" />
  </svg>
);
