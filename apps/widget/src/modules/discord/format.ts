import type { DiscordTextPart } from "@raidtech/protocol";

/** A piece of a message with its Discord formatting. */
export interface Run {
  part: DiscordTextPart;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  /** Number of the ||spoiler|| it belongs to: hidden until tapped. */
  spoiler?: number;
}

type Style = "bold" | "italic" | "underline" | "strike" | "code" | "spoiler";
const STYLES: Record<string, Style> = { "```": "code", "`": "code", "||": "spoiler", "**": "bold", __: "underline", "~~": "strike", "*": "italic", _: "italic" };
const MARK_RE = /\\([\\`*_~|])|```|`|\|\||\*\*\*|\*\*|__|~~|\*|_/g;
const WORD_RE = /[\p{L}\p{N}]/u;

type Token = { part: DiscordTextPart } | { mark: string; opens: boolean; closes: boolean; pair?: number };

/**
 * Discord's inline formatting over a message already split into text, links, mentions and emojis:
 * a mark only counts when it has its other half, anything else stays as typed ("2 * 3", "snake_case").
 */
export function formatParts(parts: DiscordTextPart[]): Run[] {
  const tokens: Token[] = [];
  const text = (v: string) => v && tokens.push({ part: { t: "text", v } });
  for (const p of parts) {
    if (p.t !== "text") {
      tokens.push({ part: p });
      continue;
    }
    let at = 0;
    for (const m of p.v.matchAll(MARK_RE)) {
      text(p.v.slice(at, m.index));
      at = m.index + m[0].length;
      if (m[1]) {
        text(m[1]); // \* : the character itself
        continue;
      }
      const before = p.v[m.index - 1] ?? "";
      const after = p.v[at] ?? "";
      // *** is bold and italic: the halves nest, so they close in the reverse order.
      const marks = m[0] !== "***" ? [m[0]] : /\s|^$/.test(after) ? ["*", "**"] : ["**", "*"];
      for (const mark of marks) {
        const loose = mark === "*" || mark === "_";
        tokens.push({
          mark,
          // Single marks hug their text, and _ does not count inside a word.
          opens: !loose || (!/\s/.test(after) && !(mark === "_" && WORD_RE.test(before))),
          closes: !loose || (!/\s/.test(before) && !(mark === "_" && WORD_RE.test(after))),
        });
      }
    }
    text(p.v.slice(at));
  }

  // Pair the marks: nested ones must close inside what holds them, nothing counts inside code.
  const open: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (!("mark" in t)) continue;
    const inCode = open.find((j) => STYLES[(tokens[j] as { mark: string }).mark] === "code");
    if (inCode !== undefined && (tokens[inCode] as { mark: string }).mark !== t.mark) continue;
    const from = t.closes ? open.map((j) => (tokens[j] as { mark: string }).mark).lastIndexOf(t.mark) : -1;
    if (from >= 0 && open[from]! < i - 1) {
      t.pair = open[from]!;
      (tokens[open[from]!] as { pair?: number }).pair = i;
      open.length = from;
    } else if (t.opens) {
      // Code opens only if it closes: a lone ` must not turn off the rest.
      if (STYLES[t.mark] === "code" && !tokens.slice(i + 2).some((x) => "mark" in x && x.mark === t.mark)) continue;
      open.push(i);
    }
  }

  const runs: Run[] = [];
  const on = new Map<Style, number>();
  tokens.forEach((t, i) => {
    if ("mark" in t && t.pair !== undefined) {
      if (t.pair > i) on.set(STYLES[t.mark]!, i);
      else on.delete(STYLES[t.mark]!);
      return;
    }
    const part: DiscordTextPart = "mark" in t ? { t: "text", v: t.mark } : t.part;
    const run: Run = { part };
    for (const [style, at] of on) {
      if (style === "spoiler") run.spoiler = at;
      else run[style] = true;
    }
    const last = runs[runs.length - 1];
    const same = last && (["bold", "italic", "underline", "strike", "code", "spoiler"] as const).every((k) => last[k] === run[k]);
    if (same && last.part.t === "text" && part.t === "text") last.part = { t: "text", v: last.part.v + part.v };
    else runs.push(run);
  });
  return runs;
}
