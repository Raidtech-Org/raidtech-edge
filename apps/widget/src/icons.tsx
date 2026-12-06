/** Inline stroke icons (24px grid, currentColor). */
import { useId } from "preact/hooks";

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

export const PinIcon = ({ filled }: { filled?: boolean }) => (
  <Svg>
    <path d="M9 3h6l-1 6 4 4H6l4-4-1-6Z" fill={filled ? "currentColor" : "none"} />
    <path d="M12 13v8" />
  </Svg>
);

export const ExpandIcon = () => (
  <Svg>
    <path d="M14 4h6v6" />
    <path d="M20 4l-7 7" />
    <path d="M10 20H4v-6" />
    <path d="M4 20l7-7" />
  </Svg>
);

export const ShrinkIcon = () => (
  <Svg>
    <path d="M20 10h-6V4" />
    <path d="M14 10l7-7" />
    <path d="M4 14h6v6" />
    <path d="M10 14l-7 7" />
  </Svg>
);

/** Side panel with a chevron: collapse to icons (or expand back when `collapsed`). */
export const CompactIcon = ({ collapsed }: { collapsed?: boolean }) => (
  <Svg>
    <rect x="3.5" y="4" width="17" height="16" rx="3" />
    <path d="M9 4v16" />
    <path d={collapsed ? "M13.5 9.5 16 12l-2.5 2.5" : "M16 9.5 13.5 12l2.5 2.5"} />
  </Svg>
);

export const MessageIcon = () => (
  <Svg>
    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-5 4v-4.2A2.5 2.5 0 0 1 4 13.5Z" />
    <path d="M8.5 8h7M8.5 11.5h4" />
  </Svg>
);

export const LiveIcon = () => (
  <Svg>
    <rect x="3" y="5" width="18" height="12" rx="2" />
    <path d="M8 21h8M12 17v4" />
    <path d="M10 9l4 2-4 2Z" fill="currentColor" />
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

/** Discord logo (filled, currentColor), for the module's dock button and home card. */
export const DiscordIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.028C.533 9.046-.319 13.58.099 18.058a.082.082 0 0 0 .031.056 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .078-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.009c.12.099.246.198.373.292a.077.077 0 0 1-.006.128 12.3 12.3 0 0 1-1.873.891.077.077 0 0 0-.041.107c.36.698.772 1.363 1.225 1.993a.076.076 0 0 0 .084.029 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03ZM8.02 15.331c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z" />
  </svg>
);

/**
 * "Off" slash for the mic and headset: a corner-to-corner bar with a transparent gap cut around it
 * (a mask, so it stays clean on any background: red key, badge, island).
 */
const Slashed = ({ off, children }: { off?: boolean; children: preact.ComponentChildren }) => {
  const id = `slash-${useId()}`;
  return (
    <Svg>
      {off && (
        <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          <rect width="24" height="24" fill="#fff" />
          <path d="M3 3l18 18" stroke="#000" stroke-width="5.2" />
        </mask>
      )}
      <g mask={off ? `url(#${id})` : undefined}>{children}</g>
      {off && <path d="M3 3l18 18" />}
    </Svg>
  );
};

export const MicIcon = ({ off }: { off?: boolean }) => (
  <Slashed off={off}>
    <rect x="9" y="2.5" width="6" height="11.5" rx="3" fill="currentColor" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
  </Slashed>
);

export const HeadphonesIcon = ({ off }: { off?: boolean }) => (
  <Slashed off={off}>
    <path d="M4.5 15v-3a7.5 7.5 0 0 1 15 0v3" />
    <rect x="3" y="13" width="5" height="8" rx="2.5" fill="currentColor" />
    <rect x="16" y="13" width="5" height="8" rx="2.5" fill="currentColor" />
  </Slashed>
);

export const HangUpIcon = () => (
  <Svg>
    <path d="M3.5 12.28c4.7-4.2 12.3-4.2 17 0l-1.8 2.6-3.6-1.2-.4-2.6c-1.8-.6-3.6-.6-5.4 0l-.4 2.6-3.6 1.2-1.8-2.6Z" />
  </Svg>
);

export const ChannelsIcon = () => (
  <Svg>
    <path d="M5 4.5h14M5 9.5h14M5 14.5h9" />
    <path d="M17 13v7M14.5 17.5 17 20l2.5-2.5" />
  </Svg>
);

export const SlidersIcon = () => (
  <Svg>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  </Svg>
);

export const GearIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.85 1.85M16.65 16.65l1.85 1.85M5.5 18.5l1.85-1.85M16.65 7.35l1.85-1.85" />
    <circle cx="12" cy="12" r="6.6" />
  </Svg>
);

export const ChatIcon = () => (
  <Svg>
    <path d="M4 5.5h16v10H9l-5 4v-14Z" />
  </Svg>
);

export const PeopleIcon = () => (
  <Svg>
    <circle cx="9" cy="8" r="3.2" />
    <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
    <path d="M15.5 4.9a3.2 3.2 0 0 1 0 6.2M17 13.6a5.5 5.5 0 0 1 3.5 5.4" />
  </Svg>
);

export const BackIcon = () => (
  <Svg>
    <path d="M15 5l-7 7 7 7" />
  </Svg>
);

export const CloseIcon = () => (
  <Svg>
    <path d="M6 6l12 12M18 6 6 18" />
  </Svg>
);

export const StarIcon = ({ filled }: { filled?: boolean }) => (
  <svg viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
    <path d="m12 3.5 2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8L12 3.5Z" />
  </svg>
);

export const HashIcon = () => (
  <Svg>
    <path d="M9.5 4 8 20M16 4l-1.5 16M4.5 9h15M4 15h15" />
  </Svg>
);

export const FileIcon = () => (
  <Svg>
    <path d="M6 3h8l4 4v14H6V3Z" />
    <path d="M14 3v4h4" />
  </Svg>
);

export const CameraIcon = ({ off }: { off?: boolean }) => (
  <Svg>
    <rect x="3" y="6.5" width="12.5" height="11" rx="2.5" />
    <path d="m15.5 10.5 5-3v9l-5-3" />
    {off && <path d="M3 4l17 17" />}
  </Svg>
);

export const ScreenIcon = () => (
  <Svg>
    <rect x="3" y="4.5" width="18" height="12" rx="2" />
    <path d="M9 20.5h6M12 16.5v4M12 13V8.5M9.5 11 12 8.5l2.5 2.5" />
  </Svg>
);

export const SoundboardIcon = () => (
  <Svg>
    <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z" />
    <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
  </Svg>
);

export const BellIcon = () => (
  <Svg>
    <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15l1.5-2Z" />
    <path d="M10 20.5a2 2 0 0 0 4 0" />
  </Svg>
);

export const SendIcon = () => (
  <Svg>
    <path d="M4 12 20 4l-5 16-3-7-8-1Z" />
    <path d="m12 13 8-9" />
  </Svg>
);

export const PhoneIcon = () => (
  <Svg>
    <path d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16.5 16.5 0 0 1 4.5 5.5a2 2 0 0 1 2-2Z" />
  </Svg>
);

export const EyeOffIcon = () => (
  <Svg>
    <path d="M3 12s3.5-6.5 9-6.5S21 12 21 12s-3.5 6.5-9 6.5S3 12 3 12Z" />
    <circle cx="12" cy="12" r="2.8" />
    <path d="M4 4l16 16" />
  </Svg>
);

export const PlusIcon = () => (
  <Svg>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);

/** The Raidtech Edge favicon mark (X:\Art\Logos\SVG\Edge favicon.svg), one colour and no tile: the Edges app, where the installed Edges live. */
export const EdgesIcon = () => (
  <svg viewBox="45 43 426 426" aria-hidden="true">
    <path d="M336 112 H120 V400 H336 M120 256 H224" fill="none" stroke="currentColor" stroke-width="40" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx="360" cy="256" r="56" fill="currentColor" />
  </svg>
);

/** Three dots: more actions. */
export const MoreIcon = () => (
  <Svg>
    <circle cx="5.5" cy="12" r="1.2" fill="currentColor" />
    <circle cx="12" cy="12" r="1.2" fill="currentColor" />
    <circle cx="18.5" cy="12" r="1.2" fill="currentColor" />
  </Svg>
);

/** A shopping bag: the Store. */
export const StoreIcon = () => (
  <Svg>
    <path d="M5 8h14l-1.2 11.2a1.5 1.5 0 0 1-1.5 1.3H7.7a1.5 1.5 0 0 1-1.5-1.3z" />
    <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
  </Svg>
);

/** A shield with a tick: reviewed before it was published. */
export const VerifiedIcon = () => (
  <Svg>
    <path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z" />
    <path d="m8.8 12 2.2 2.2 4.2-4.4" />
  </Svg>
);

/** Arrow into a tray: download / install. */
export const DownloadIcon = () => (
  <Svg>
    <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />
  </Svg>
);

export const TrashIcon = () => (
  <Svg>
    <path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l.9 12.2a1.5 1.5 0 0 0 1.5 1.3h6.2a1.5 1.5 0 0 0 1.5-1.3L17.5 7" />
  </Svg>
);

export const UpIcon = () => (
  <Svg>
    <path d="M5 15l7-7 7 7" />
  </Svg>
);

export const DownIcon = () => (
  <Svg>
    <path d="M5 9l7 7 7-7" />
  </Svg>
);

/** A folder (open the modules folder). */
export const FolderIcon = () => (
  <Svg>
    <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4l2 2.5h9A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" />
  </Svg>
);

/** Two arrows in a circle: reload. */
export const ReloadIcon = () => (
  <Svg>
    <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
  </Svg>
);

export const CheckIcon = () => (
  <Svg>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Svg>
);

/** Four arrows: rearrange. */
export const ArrangeIcon = () => (
  <Svg>
    <path d="M12 3v18M3 12h18" />
    <path d="m9.5 5.5 2.5-2.5 2.5 2.5M9.5 18.5l2.5 2.5 2.5-2.5M5.5 9.5 3 12l2.5 2.5M18.5 9.5 21 12l-2.5 2.5" />
  </Svg>
);

export const SearchIcon = () => (
  <Svg>
    <circle cx="10.5" cy="10.5" r="6" />
    <path d="m15 15 5 5" />
  </Svg>
);

export const PlugIcon = () => (
  <Svg>
    <path d="M9 3v5M15 3v5" />
    <path d="M6 8h12v3a6 6 0 0 1-12 0V8Z" />
    <path d="M12 17v4" />
  </Svg>
);

export const MusicIcon = () => (
  <Svg>
    <path d="M9 18V5.5l11-2V16" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="17.5" cy="16" r="2.5" />
    <path d="M9 9.5l11-2" />
  </Svg>
);

/** Media module: a screen with a play button and a note (music, videos). */
export const MediaIcon = () => (
  <Svg>
    <rect x="2.5" y="4" width="19" height="13" rx="2.5" />
    <path d="M10 7.8v5.4l4.6-2.7Z" />
    <path d="M8 21h8" />
  </Svg>
);

/** Filled transport icons (play, pause, next, previous). */
const Fill = ({ children }: { children: preact.ComponentChildren }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    {children}
  </svg>
);

export const PlayIcon = () => (
  <Fill>
    <path d="M8 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 8 5.2Z" />
  </Fill>
);

export const PauseIcon = () => (
  <Fill>
    <rect x="6" y="4.5" width="4.2" height="15" rx="1.4" />
    <rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4" />
  </Fill>
);

export const NextIcon = () => (
  <Fill>
    <path d="M5 6.2v11.6a1 1 0 0 0 1.55.83L15 13v4.8a1 1 0 0 0 1 1h1.5a1 1 0 0 0 1-1V6.2a1 1 0 0 0-1-1H16a1 1 0 0 0-1 1V11L6.55 5.37A1 1 0 0 0 5 6.2Z" />
  </Fill>
);

export const PrevIcon = () => (
  <Fill>
    <path d="M19 6.2v11.6a1 1 0 0 1-1.55.83L9 13v4.8a1 1 0 0 1-1 1H6.5a1 1 0 0 1-1-1V6.2a1 1 0 0 1 1-1H8a1 1 0 0 1 1 1V11l8.45-5.63A1 1 0 0 1 19 6.2Z" />
  </Fill>
);

export const ShuffleIcon = () => (
  <Svg>
    <path d="M3 7h3.5c2.5 0 3.7 1.3 5 4.5S14 17 16.5 17H21" />
    <path d="M3 17h3.5c1.6 0 2.7-.6 3.6-1.8M13.9 8.8C14.8 7.6 15 7 16.5 7H21" />
    <path d="m18 4 3 3-3 3M18 14l3 3-3 3" />
  </Svg>
);

export const RepeatIcon = ({ one }: { one?: boolean }) => (
  <Svg>
    <path d="M4 11V9.5A3.5 3.5 0 0 1 7.5 6H20" />
    <path d="m17 3 3 3-3 3" />
    <path d="M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H4" />
    <path d="m7 21-3-3 3-3" />
    {one && <path d="M11.2 10.5 12.5 9.8V14.2" stroke-width="1.6" />}
  </Svg>
);

export const VolumeIcon = ({ level = 2, off }: { level?: 0 | 1 | 2; off?: boolean }) => (
  <Svg>
    <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z" />
    {off ? (
      <path d="m16 9.5 5 5M21 9.5l-5 5" />
    ) : (
      <>
        {level >= 1 && <path d="M15.5 9a4 4 0 0 1 0 6" />}
        {level >= 2 && <path d="M18 6.5a7.5 7.5 0 0 1 0 11" />}
      </>
    )}
  </Svg>
);

export const LyricsIcon = () => (
  <Svg>
    <path d="M3.5 4.85h10M3.5 9.35h10M3.5 13.85h6" />
    <path d="M16.5 17.35v-10l4-1" />
    <circle cx="14.8" cy="17.35" r="1.8" />
  </Svg>
);

/** Queue: a list with a play mark on its first line. */
export const QueueIcon = () => (
  <Svg>
    <path d="M3.5 5.5l4 2.5-4 2.5Z" fill="currentColor" />
    <path d="M11 8h9.5M3.5 14h17M3.5 18.5h17" />
  </Svg>
);

export const SourcesIcon = () => (
  <Svg>
    <rect x="3" y="3.5" width="18" height="13" rx="2.5" />
    <path d="M8 20.5h8" />
    <path d="M10.5 8v5l4-2.5-4-2.5Z" fill="currentColor" />
  </Svg>
);
