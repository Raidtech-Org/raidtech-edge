// Line icons of the raid controls (drawn for this Edge, same stroke style as the interface's).
import type { ComponentChildren } from "preact";

const Svg = ({ children }: { children: ComponentChildren }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const FlashlightIcon = ({ on }: { on?: boolean }) => (
  <Svg>
    <path d="M7 3h10l-2 6v11a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V9L7 3Z" />
    <path d="M9 9h6" />
    {on && <path d="M12 13v2" />}
  </Svg>
);

export const MapIcon = () => (
  <Svg>
    <path d="M3.5 6.5 9 4l6 2.5L20.5 4v13.5L15 20l-6-2.5L3.5 20V6.5Z" />
    <path d="M9 4v13.5M15 6.5V20" />
  </Svg>
);

export const BackpackIcon = () => (
  <Svg>
    <path d="M6 9a6 6 0 0 1 12 0v10a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19V9Z" />
    <path d="M9.5 3.8V3h5v.8M9 14h6v3H9z" />
  </Svg>
);

export const PartyIcon = () => (
  <Svg>
    <circle cx="8" cy="9" r="2.6" />
    <circle cx="16" cy="9" r="2.6" />
    <path d="M3.5 18a4.5 4.5 0 0 1 9 0M11.5 18a4.5 4.5 0 0 1 9 0" />
  </Svg>
);

export const ProximityIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="2" />
    <path d="M8 8a5.6 5.6 0 0 0 0 8M16 8a5.6 5.6 0 0 1 0 8M5 5a9.9 9.9 0 0 0 0 14M19 5a9.9 9.9 0 0 1 0 14" />
  </Svg>
);

export const HudIcon = () => (
  <Svg>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M12 10v4M10 12h4M6 8h3M15 16h3" />
  </Svg>
);

export const PingIcon = () => (
  <Svg>
    <path d="M12 21s6-5.4 6-11a6 6 0 0 0-12 0c0 5.6 6 11 6 11Z" />
    <circle cx="12" cy="10" r="2.2" />
  </Svg>
);

export const LoudnessIcon = () => (
  <Svg>
    <path d="M4 10v4h3l5 4V6L7 10H4Z" />
    <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
  </Svg>
);
