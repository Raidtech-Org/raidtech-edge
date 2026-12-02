/** Inline stroke icons (24px grid, currentColor). */
const Svg = ({ children }: { children: preact.ComponentChildren }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const HomeIcon = () => (
  <Svg>
    <path d="M3 10.5 12 3l9 7.5" />
    <path d="M5 9.5V20h14V9.5" />
    <path d="M10 20v-5h4v5" />
  </Svg>
);

export const GridIcon = () => (
  <Svg>
    <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
  </Svg>
);

export const PulseIcon = () => (
  <Svg>
    <path d="M3 12h4l2.5-6 5 12 2.5-6H21" />
  </Svg>
);

export const HeadsetIcon = () => (
  <Svg>
    <path d="M4 15v-3a8 8 0 0 1 16 0v3" />
    <rect x="3" y="14" width="4.5" height="6.5" rx="1.8" />
    <rect x="16.5" y="14" width="4.5" height="6.5" rx="1.8" />
  </Svg>
);

export const MicIcon = ({ off }: { off?: boolean }) => (
  <Svg>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    {off && <path d="M4 4l16 16" />}
  </Svg>
);

export const HeadphonesIcon = ({ off }: { off?: boolean }) => (
  <Svg>
    <path d="M4 17v-5a8 8 0 0 1 16 0v5" />
    <path d="M4 15h3v5H5.5A1.5 1.5 0 0 1 4 18.5V15ZM20 15h-3v5h1.5a1.5 1.5 0 0 0 1.5-1.5V15Z" />
    {off && <path d="M4 4l16 16" />}
  </Svg>
);

export const PlugIcon = () => (
  <Svg>
    <path d="M9 3v5M15 3v5" />
    <path d="M6 8h12v3a6 6 0 0 1-12 0V8Z" />
    <path d="M12 17v4" />
  </Svg>
);
