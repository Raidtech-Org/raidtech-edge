// Pieces shared by the pages, drawn after the game's menus: top bar with outlined tabs, key-cap hints at the
// bottom, settings rows with ‹ value ›, OUI/NON boxes with a check, section titles with a rule.
import type { ComponentChildren } from "preact";
import { tr } from "../../apps/widget/src/i18n.ts";

export interface Tab {
  id: string;
  label: string;
  dot?: boolean;
}

export function Top({ tabs, current, onTab, onBack, title, right }: {
  tabs?: Tab[];
  current?: string;
  onTab?(id: string): void;
  onBack?(): void;
  title?: string;
  right?: ComponentChildren;
}) {
  return (
    <header class="ar-top">
      {onBack && (
        <>
          <button class="ar-back" onClick={onBack} aria-label={tr("Back", "Retour")}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M14.5 6.5 9 12l5.5 5.5" />
            </svg>
          </button>
          <i class="ar-sep" />
        </>
      )}
      {title && <h1 class="ar-title">{title}</h1>}
      {tabs && (
        <nav class="ar-tabs">
          {tabs.map((t) => (
            <button key={t.id} class={t.id === current ? "on" : ""} onClick={() => onTab?.(t.id)}>
              {t.dot && <i class="ar-live" />}
              {t.label}
            </button>
          ))}
        </nav>
      )}
      <div class="ar-top-right">{right}</div>
    </header>
  );
}

export interface Hint {
  icon: ComponentChildren;
  label: string;
  on?: boolean;
  disabled?: boolean;
  onPress(): void;
}

/** Line icons of our own for the bottom buttons, in the stroke of the rest. */
const Svg = ({ children }: { children: ComponentChildren }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {children}
  </svg>
);
export const ListIcon = () => (
  <Svg>
    <path d="M9 6.5h11M9 12h11M9 17.5h11" />
    <circle class="dot" cx="4.6" cy="6.5" r="1.4" />
    <circle class="dot" cx="4.6" cy="12" r="1.4" />
    <circle class="dot" cx="4.6" cy="17.5" r="1.4" />
  </Svg>
);
export const MapIcon = () => (
  <Svg>
    <path d="M3.5 6.5 9 4l6 2.5L20.5 4v13.5L15 20l-6-2.5-5.5 2.5z" />
    <path d="M9 4v13.5M15 6.5V20" />
  </Svg>
);
export const BellIcon = () => (
  <Svg>
    <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z" />
    <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
  </Svg>
);
export const SlidersIcon = () => (
  <Svg>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  </Svg>
);
export const BackIcon = () => (
  <Svg>
    <path d="M19.5 12h-14M11 6l-6 6 6 6" />
  </Svg>
);
export const RefreshIcon = () => (
  <Svg>
    <path d="M19.5 11A7.5 7.5 0 0 0 6 7.2L4.5 9M4.5 13A7.5 7.5 0 0 0 18 16.8l1.5-1.8" />
    <path d="M4.5 4.5V9H9M19.5 19.5V15H15" />
  </Svg>
);
export const StarIcon = ({ filled }: { filled?: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" class={filled ? "filled" : ""}>
    <path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" />
  </svg>
);

/** The bottom line of buttons, as the game's white pills: an icon in a dark disc, a label. Yellow when on. */
export function Hints({ hints, right }: { hints: Hint[]; right?: ComponentChildren }) {
  return (
    <footer class="ar-hints">
      {hints.map((h, i) => (
        <button key={i} class={`ar-hint${h.on ? " on" : ""}`} onClick={h.onPress} disabled={h.disabled} aria-pressed={h.on}>
          <i class="ar-hint-ico">{h.icon}</i>
          {h.label}
        </button>
      ))}
      {right && <span class="ar-hints-right">{right}</span>}
    </footer>
  );
}

export const Section = ({ title, children }: { title: string; children: ComponentChildren }) => (
  <section class="ar-section">
    <h2 class="ar-h">{title}</h2>
    {children}
  </section>
);

/** A settings row: label, then ‹ value › (the whole row steps forward). */
export function Row({ label, value, onPrev, onNext }: { label: string; value: string; onPrev(): void; onNext(): void }) {
  return (
    <div class="ar-row" role="button" tabIndex={0} onClick={onNext}>
      <span>{label}</span>
      <span class="ar-row-val">
        <strong>{value}</strong>
        <button
          aria-label={tr("Previous", "Précédent")}
          onClick={(e) => {
            e.stopPropagation();
            onPrev();
          }}
        >
          ‹
        </button>
        <button aria-label={tr("Next", "Suivant")}>›</button>
      </span>
    </div>
  );
}

/** The game's switch: a grey track, or a yellow one with a dark knob holding a check. */
export const Switch = ({ on }: { on: boolean }) => (
  <span class={`ar-switch${on ? " on" : ""}`} aria-hidden="true">
    <i>
      <svg viewBox="0 0 24 24">
        <path d="M6.5 12.5l3.6 3.6 7.4-7.6" />
      </svg>
    </i>
  </span>
);

/** A settings line that switches on and off: the label, then the switch (the whole line is the button). */
export const Toggle = ({ label, on, onPress }: { label: string; on: boolean; onPress(): void }) => (
  <button class={`ar-toggle${on ? " on" : ""}`} role="switch" aria-checked={on} onClick={onPress}>
    <span>{label}</span>
    <Switch on={on} />
  </button>
);

/** Settings: in landscape a narrow column on the left and a wide one on the right, both in view; one column upright. */
export const SettingsPage = ({ side, main }: { side: ComponentChildren; main: ComponentChildren }) => (
  <div class="ar-scroll ar-settings">
    <div class="ar-settings-side">{side}</div>
    <div class="ar-settings-main">{main}</div>
  </div>
);

export const Tag = ({ kind = "", children }: { kind?: string; children: ComponentChildren }) => <em class={`ar-tag ${kind}`}>{children}</em>;

/** Rounds in the game's HUD style: always three digits. */
export const pad3 = (n: number | undefined) => (n === undefined ? "–––" : String(Math.min(n, 999)).padStart(3, "0"));
