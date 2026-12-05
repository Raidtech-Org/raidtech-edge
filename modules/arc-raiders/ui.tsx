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
  key: ComponentChildren;
  label: string;
  on?: boolean;
  disabled?: boolean;
  onPress(): void;
}

/** The game's bottom line of key caps and labels: here every one is a button. */
export function Hints({ hints, right }: { hints: Hint[]; right?: ComponentChildren }) {
  return (
    <footer class="ar-hints">
      {hints.map((h, i) => (
        <button key={i} class={`ar-hint${h.on ? " on" : ""}`} onClick={h.onPress} disabled={h.disabled} aria-pressed={h.on}>
          <kbd>{h.key}</kbd>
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

/** Outlined box, with the game's yellow check in its corner when chosen. */
export const Opt = ({ on, children, onPress }: { on: boolean; children: ComponentChildren; onPress(): void }) => (
  <button class={`ar-opt${on ? " on" : ""}`} aria-pressed={on} onClick={onPress}>
    {children}
    {on && <i class="ar-check" />}
  </button>
);

export const Tag = ({ kind = "", children }: { kind?: string; children: ComponentChildren }) => <em class={`ar-tag ${kind}`}>{children}</em>;

/** Rounds in the game's HUD style: always three digits. */
export const pad3 = (n: number | undefined) => (n === undefined ? "–––" : String(Math.min(n, 999)).padStart(3, "0"));
