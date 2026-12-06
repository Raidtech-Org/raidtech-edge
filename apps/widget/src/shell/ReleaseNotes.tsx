import type { ComponentChildren } from "preact";
import type { HubReleaseNotes, Lang } from "@raidtech/protocol";
import { tr } from "../i18n.ts";

/**
 * What's new in the versions waiting to be installed, in the Xeneon's language (English when a
 * release has no French notes). The notes are the Markdown of the GitHub releases; only what they
 * use is rendered (## headings, "- " lists, **bold**, `code`, [links](…) as plain text), without
 * innerHTML.
 */
export function ReleaseNotes({ notes, lang, installed }: { notes: HubReleaseNotes[]; lang: Lang; installed?: boolean }) {
  const shown = notes.map((n) => ({ version: n.version, text: tidy(lang === "fr" && n.fr ? n.fr : n.en) })).filter((n) => n.text);
  if (!shown.length) return null;
  return (
    <div class={`cp-notes${installed ? " installed" : ""}`} aria-label={tr("What's new", "Nouveautés")}>
      {shown.map((n) => (
        <section key={n.version}>
          <h4>
            {installed
              ? tr(`In version ${n.version}`, `Dans la version ${n.version}`)
              : tr(`What's new in ${n.version}`, `Nouveautés de la ${n.version}`)}
          </h4>
          {blocks(n.text)}
        </section>
      ))}
    </div>
  );
}

/** Drops what does not help on the Xeneon: how to update (the button is right there) and the iCUE widget footer. */
function tidy(md: string): string {
  return md
    .replace(/\r\n/g, "\n")
    .replace(/^##\s*(Install \/ update|Installer \/ mettre à jour)\s*\n[\s\S]*?(?=^##\s|(?![\s\S]))/gim, "")
    .replace(/\s*(Update from the (Xeneon|Edge)|Mets à jour depuis le Xeneon)[^\n]*?RaidtechEdgeHub\.exe`?\.?/g, "")
    .replace(/^(The iCUE widget\b|Pas besoin de réimporter le widget iCUE)[^\n]*$/gim, "")
    .trim();
}

interface Item {
  depth: number;
  text: string;
}

function blocks(md: string): ComponentChildren[] {
  const out: ComponentChildren[] = [];
  let para: string[] = [];
  let items: Item[] = [];
  const flush = () => {
    if (para.length) out.push(<p key={out.length}>{inline(para.join(" "))}</p>);
    if (items.length) out.push(list(items, out.length));
    para = [];
    items = [];
  };
  for (const raw of md.split("\n")) {
    const line = raw.trimEnd();
    const bullet = /^(\s*)[-*]\s+(.*)$/.exec(line);
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (!line.trim()) flush();
    else if (heading) {
      flush();
      out.push(<h5 key={out.length}>{inline(heading[1]!)}</h5>);
    } else if (bullet) {
      if (para.length) {
        out.push(<p key={out.length}>{inline(para.join(" "))}</p>);
        para = [];
      }
      items.push({ depth: bullet[1]!.length >= 2 ? 1 : 0, text: bullet[2]! });
    } else if (items.length) items[items.length - 1]!.text += ` ${line.trim()}`; // a wrapped list line
    else para.push(line.trim());
  }
  flush();
  return out;
}

/** Top-level items, each with its sub-items under it. */
function list(items: Item[], key: number) {
  const top: { text: string; sub: string[] }[] = [];
  for (const it of items) {
    if (it.depth && top.length) top[top.length - 1]!.sub.push(it.text);
    else top.push({ text: it.text, sub: [] });
  }
  return (
    <ul key={key}>
      {top.map((t, i) => (
        <li key={i}>
          {inline(t.text)}
          {t.sub.length > 0 && (
            <ul>
              {t.sub.map((s, j) => (
                <li key={j}>{inline(s)}</li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

function inline(text: string): ComponentChildren[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>;
    const link = /^\[([^\]]+)\]\([^)]+\)$/.exec(part);
    return link ? link[1] : part;
  });
}
