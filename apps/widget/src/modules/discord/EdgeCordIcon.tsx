/**
 * EdgeCord's one-color mark (currentColor), for its dock button and home card: you in the middle in the
 * speaking ring, your friends on each side, the Xeneon bar under you. The details are cut out
 * (masks, ids from useId so two copies on screen never share one), so it works on any background.
 * The full-color icon (icon.svg in the manifest) is the one the Edges app and the Store show.
 */
import { useId } from "preact/hooks";

/** Head and shoulders of an avatar of radius r, as black shapes for a mask. */
const Silhouette = ({ cx, cy, r }: { cx: number; cy: number; r: number }) => (
  <>
    <circle cx={cx} cy={cy - r * 0.22} r={r * 0.34} fill="#000" />
    <ellipse cx={cx} cy={cy + r * 0.62} rx={r * 0.62} ry={r * 0.42} fill="#000" />
  </>
);

export const EdgeCordIcon = () => {
  const id = useId();
  const friends = `ec-f-${id}`;
  const you = `ec-y-${id}`;
  return (
    <svg viewBox="10 16 100 100" fill="currentColor" aria-hidden="true">
      <defs>
        <mask id={friends}>
          <rect width="120" height="120" fill="#fff" />
          <circle cx="60" cy="52" r="29" fill="#000" />
        </mask>
        <mask id={you}>
          <rect width="120" height="120" fill="#fff" />
          <Silhouette cx={60} cy={52} r={19} />
        </mask>
      </defs>
      <g mask={`url(#${friends})`}>
        <circle cx="26" cy="49" r="7" />
        <path d="M12 71a14 13 0 0 1 28 0z" />
        <circle cx="94" cy="49" r="7" />
        <path d="M80 71a14 13 0 0 1 28 0z" />
      </g>
      <circle cx="60" cy="52" r="24.5" fill="none" stroke="currentColor" stroke-width="5" />
      <circle cx="60" cy="52" r="19" mask={`url(#${you})`} />
      <rect x="20.5" y="89.5" width="79" height="16" rx="8" fill="none" stroke="currentColor" stroke-width="3" />
      <rect x="30" y="95.5" width="26" height="4" rx="2" />
      <circle cx="89" cy="97.5" r="4" />
    </svg>
  );
};
