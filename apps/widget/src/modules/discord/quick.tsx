import { useState } from "preact/hooks";
import { savePref, useSharedPref } from "../../hooks.ts";
import { tr } from "../../i18n.ts";
import { PlusIcon, TrashIcon, UpIcon } from "../../icons.tsx";
import { Sheet } from "./parts.tsx";

const QUICK = "discord.quickReplies";
const MAX_QUICK = 12;
const defaults = () => tr("On my way!|2 min|gg|brb|👍", "J'arrive !|2 min|gg|Je reviens|👍").split("|");

/** The replies sent in one tap, above the message bar. */
export function useQuickReplies(): string[] {
  const [saved] = useSharedPref<string[] | null>(QUICK, null);
  return Array.isArray(saved) ? saved.filter((q) => typeof q === "string" && q.trim()) : defaults();
}

/** Edits them; saved as they are typed (an empty one is not kept). */
export function QuickSheet({ onClose }: { onClose(): void }) {
  const current = useQuickReplies();
  const [rows, setRows] = useState(() => current.map((text, id) => ({ id, text })));
  const change = (next: typeof rows) => {
    setRows(next);
    // Twice the same reply would be two chips with one key: keep the first.
    savePref(QUICK, [...new Set(next.map((r) => r.text.trim()).filter(Boolean))]);
  };
  const up = (i: number) => {
    const next = [...rows];
    [next[i - 1], next[i]] = [next[i]!, next[i - 1]!];
    change(next);
  };
  const nextId = Math.max(-1, ...rows.map((r) => r.id)) + 1;
  return (
    <Sheet title={tr("Quick replies", "Réponses rapides")} onClose={onClose} wide>
      <ul class="dc-edit-list two">
        {rows.map((r, i) => (
          <li key={r.id} class="dc-edit-row">
            <button class="dc-chip square" disabled={i === 0} onClick={() => up(i)} aria-label={tr("Move up", "Monter")}>
              <UpIcon />
            </button>
            <input
              class="dc-input"
              value={r.text}
              maxLength={200}
              placeholder={tr("Your reply", "Ta réponse")}
              aria-label={tr(`Reply ${i + 1}`, `Réponse ${i + 1}`)}
              ref={(el) => {
                // A new row is there to be typed in.
                if (el && !r.text && document.activeElement?.tagName !== "INPUT") el.focus();
              }}
              onInput={(e) => change(rows.map((x) => (x.id === r.id ? { ...x, text: e.currentTarget.value } : x)))}
            />
            {/* A few words, typed again in seconds: no question asked. ui-craft-detect-ignore-next-line */}
            <button class="dc-chip square" onClick={() => change(rows.filter((x) => x.id !== r.id))} aria-label={tr("Delete", "Supprimer")}>
              <TrashIcon />
            </button>
          </li>
        ))}
      </ul>
      <div class="dc-edit-row">
        <button class="dc-chip strong" disabled={rows.length >= MAX_QUICK || rows.some((r) => !r.text.trim())} onClick={() => setRows([...rows, { id: nextId, text: "" }])}>
          <PlusIcon />
          {tr("Add a reply", "Ajouter une réponse")}
        </button>
        <button
          class="dc-chip"
          onClick={() => {
            savePref(QUICK, null);
            setRows(defaults().map((text, i) => ({ id: nextId + i, text })));
          }}
        >
          {tr("Back to the original ones", "Revenir à celles d'origine")}
        </button>
      </div>
    </Sheet>
  );
}
