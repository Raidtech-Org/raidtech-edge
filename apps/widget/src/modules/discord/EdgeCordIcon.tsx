/**
 * EdgeCord's one-color mark (currentColor), for its dock button and home card: you in the middle in the
 * speaking ring, your friends on each side, your voice under you, their hard shadow see-through. The details are
 * cut out (masks, ids from useId so two copies on screen never share one), so it works on any background.
 * The full-color icon (icon.svg in the manifest, the same shapes) is the one the Edges app and the Store show.
 */
import { useId } from "preact/hooks";

/** The voice: x, y and height of each bar. */
const WAVE = [
  [21, 88, 6],
  [30, 84.5, 13],
  [39, 87, 8],
  [48, 82.5, 17],
  [57, 79, 24],
  [66, 82.5, 17],
  [75, 87, 8],
  [84, 84.5, 13],
  [93, 88, 6],
];

export const EdgeCordIcon = () => {
  const id = useId();
  const gap = `ec-g-${id}`;
  const cut = `ec-c-${id}`;
  const discs = (
    <>
      <g mask={`url(#${gap})`}>
        <circle cx="22" cy="47" r="15" />
        <circle cx="98" cy="47" r="15" />
      </g>
      <circle cx="60" cy="43" r="28" />
    </>
  );
  const wave = WAVE.map(([x, y, h]) => <rect key={x} x={x} y={y} width="6" height={h} rx="3" />);
  return (
    <svg viewBox="2 3.5 116 116" fill="currentColor" aria-hidden="true">
      <defs>
        <mask id={gap}>
          <rect width="120" height="120" fill="#fff" />
          <circle cx="60" cy="43" r="32" fill="#000" />
        </mask>
        <mask id={cut}>
          <rect width="120" height="120" fill="#fff" />
          <g fill="#000">
            <path fill-rule="evenodd" d="M60 19a24 24 0 1 0 .01 0ZM60 24a19 19 0 1 1-.01 0Z" />
            <circle cx="60" cy="38" r="6" />
            <path d="M49 56a11 9 0 0 1 22 0z" />
            <circle cx="20.5" cy="43" r="4" />
            <path d="M13.5 55.5a7 5.5 0 0 1 14 0z" />
            <circle cx="99.5" cy="43" r="4" />
            <path d="M92.5 55.5a7 5.5 0 0 1 14 0z" />
          </g>
        </mask>
      </defs>
      <g opacity=".35" transform="translate(0 5)">
        {discs}
        {wave}
      </g>
      <g mask={`url(#${cut})`}>{discs}</g>
      {wave}
    </svg>
  );
};
