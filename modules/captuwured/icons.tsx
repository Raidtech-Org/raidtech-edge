import type { ComponentChildren } from "preact";

/** Captuwured's mark in one color, for its dock button and home card; icon.svg is the one of the Edges app and the Store. */
export const CaptuwuredIcon = () => (
  <svg viewBox="24 22 208 208" fill="currentColor" aria-hidden="true">
    <path fill-opacity=".45" d="M78 213.67A92 92 0 0 1 170 54.33L153 83.77A58 58 0 0 0 95 184.23Z" />
    <path d="M179 38.33A92 92 0 0 1 87 197.67L104 168.23A58 58 0 0 0 162 67.77Z" />
  </svg>
);

const Svg = ({ children }: { children: ComponentChildren }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {children}
  </svg>
);

/** The last moments, kept: a clock turning back around a clip. */
export const ClipIcon = () => (
  <Svg>
    <path d="M4.5 8.5A8.5 8.5 0 1 1 3.5 12" />
    <path d="M4 4v4.5h4.5" />
    <path d="M10.3 9v6l4.7-3Z" fill="currentColor" />
  </Svg>
);
export const ShotIcon = () => (
  <Svg>
    <path d="M4 7.5h3.2L9 5h6l1.8 2.5H20a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1Z" />
    <circle cx="12" cy="13" r="3.4" />
  </Svg>
);
/** A picture that grows past its frame. */
export const EnlargeIcon = () => (
  <Svg>
    <rect x="3.5" y="12" width="8.5" height="8.5" rx="1.5" fill="currentColor" />
    <path d="M3.5 8V5a1.5 1.5 0 0 1 1.5-1.5h14A1.5 1.5 0 0 1 20.5 5v14a1.5 1.5 0 0 1-1.5 1.5h-3" />
    <path d="M13 11l3.5-3.5M13.2 7.5h3.3v3.3" />
  </Svg>
);
export const StartIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="3.6" fill="currentColor" />
  </Svg>
);
export const StopIcon = () => (
  <Svg>
    <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
  </Svg>
);
export const DoneIcon = () => (
  <Svg>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Svg>
);
export const AlertIcon = () => (
  <Svg>
    <path d="M12 4.5 21 19.5H3Z" />
    <path d="M12 10.5v4" />
    <path d="M12 17v.1" />
  </Svg>
);
