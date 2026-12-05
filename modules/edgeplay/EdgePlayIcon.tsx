/**
 * EdgePlay's one-color mark (currentColor), for its dock button and home card: a game cover with a play
 * triangle cut out of it, between the edges of its neighbors in the library. The full-color icon (icon.svg in the
 * manifest) is the one the Edges app and the Store show.
 */
export const EdgePlayIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="1.6" y="5.5" width="2.4" height="13" rx="1.2" fill-opacity=".45" />
    <rect x="20" y="5.5" width="2.4" height="13" rx="1.2" fill-opacity=".45" />
    <path
      fill-rule="evenodd"
      d="M8.5 2.5h7a3 3 0 0 1 3 3v13a3 3 0 0 1-3 3h-7a3 3 0 0 1-3-3v-13a3 3 0 0 1 3-3Zm1.7 6.4v6.2a.9.9 0 0 0 1.37.77l5-3.1a.9.9 0 0 0 0-1.54l-5-3.1a.9.9 0 0 0-1.37.77Z"
    />
  </svg>
);
