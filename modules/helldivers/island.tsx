// DiverLink's island (Raidtech Edge Hub 0.16+, drawn by the hub): a short pop-up, 6 s each while an island shows it,
// when the war moves: a new Major Order, a defense starting, a planet held, lost or liberated (each one can be turned
// off in DiverLink's settings). Kept in the control panel's recent pop-ups. Nothing stays in the island between them:
// the war is slow, and a pill always there would only take room.
import { useEffect } from "preact/hooks";
import { tr, useLang } from "../../apps/widget/src/i18n.ts";
import type { IslandSpec } from "../../apps/widget/src/modules/types.ts";
import { AlertGlyph } from "./glyphs.tsx";
import { POPUP_MS, currentPopup, dropPopup, useWar, watchPopups } from "./store.ts";
import type { HdAlert } from "./types.ts";
import { factionName } from "./war.ts";

/** The pop-up's first line: what happened. */
export const alertTitle = (a: HdAlert) => {
  switch (a.kind) {
    case "order":
      return tr("New Major Order", "Nouvel ordre prioritaire");
    case "defense":
      return tr(`Defend ${a.title}`, `Défendez ${a.title}`);
    case "held":
      return tr(`${a.title} held`, `${a.title} tenue`);
    case "lost":
      return tr(`${a.title} lost`, `${a.title} perdue`);
    case "liberated":
      return tr(`${a.title} liberated`, `${a.title} libérée`);
  }
};

/** Its second line. */
export const alertSubtitle = (a: HdAlert, lang: "en" | "fr") => {
  switch (a.kind) {
    case "order":
      return a.title;
    case "defense":
      return a.enemy ? tr(`${factionName(a.enemy, lang)} attack`, `Attaque des ${factionName(a.enemy, lang)}`) : tr("Under attack", "Attaquée");
    case "held":
      return tr("Defense won", "Défense réussie");
    case "lost":
      return tr("Fallen to the enemy", "Tombée aux mains de l'ennemi");
    case "liberated":
      return tr("Back to Managed Democracy", "Rendue à la Démocratie contrôlée");
  }
};

/**
 * The pop-up's glyph, its tone's color: drawn while the island shows the pop-up (whole or slim), so its 6 s only run
 * then. A pop-up nobody shows waits, for 10 minutes at most.
 */
function Glyph({ kind }: { kind: HdAlert["kind"] }) {
  useEffect(() => watchPopups(), []);
  return (
    <span class={`dl-isl-glyph ${kind}`}>
      <AlertGlyph kind={kind} />
    </span>
  );
}

export function useDiverIsland(): IslandSpec | null {
  const lang = useLang();
  useWar(); // re-renders when the pop-up changes
  const a = currentPopup();
  if (!a) return null;
  return {
    key: `dl-${a.id}`,
    priority: "info",
    notify: true,
    tone: a.kind === "lost" || a.kind === "defense" ? "danger" : undefined,
    leading: { icon: () => <Glyph kind={a.kind} /> },
    title: alertTitle(a),
    subtitle: alertSubtitle(a, lang === "fr" ? "fr" : "en"),
    progress: POPUP_MS,
    onOpen: dropPopup,
    // Next to other islands: the glyph alone.
    slim: { title: undefined, subtitle: undefined, progress: undefined },
  };
}
