// The eight views, in VIEW_IDS order: their component, their group on the Settings page, whether the shell puts the
// lead game first for them, their name and one line on what they are.
//
// INCOMPLETE views (Sunrise, Moons) stay in the code but are not offered: Settings leaves them out and a library saved
// on one of them shows Featured instead (shownView). The hub still accepts their ids, so a saved choice survives and
// comes back once a view is finished and its `incomplete` flag removed.
import type { ComponentType } from "preact";
import { tr } from "../../../apps/widget/src/i18n.ts";
import type { ViewId } from "../types.ts";
import { Cartridges } from "./Cartridges.tsx";
import { Carousel } from "./Carousel.tsx";
import { Featured } from "./Featured.tsx";
import { Grid } from "./Grid.tsx";
import { Horizon } from "./Horizon.tsx";
import { List } from "./List.tsx";
import { Moons } from "./Moons.tsx";
import { Shelf } from "./Shelf.tsx";
import type { ViewProps } from "./types.ts";

export interface ViewEntry {
  View: ComponentType<ViewProps>;
  /** "special": shown under Classic as « Spéciales ». */
  group: "classic" | "special";
  /** The shell passes `leadFirst(list, runningId, hiddenTab)` (running, else last played, first). */
  lead: boolean;
  /** Not finished: hidden from Settings, never shown (see the note at the top). */
  incomplete?: true;
  name(): string;
  line(): string;
}

/** The view to show for a saved choice: Featured when it is unknown or not finished. */
export const shownView = (v: ViewId | undefined): ViewId => (v && VIEWS[v] && !VIEWS[v].incomplete ? v : "featured");

export const VIEWS: Record<ViewId, ViewEntry> = {
  featured: {
    View: Featured,
    group: "classic",
    lead: true,
    name: () => tr("Featured", "À la une"),
    line: () => tr("Your last game big, Play right there", "Ton dernier jeu en grand, Jouer à portée"),
  },
  grid: {
    View: Grid,
    group: "classic",
    lead: false,
    name: () => tr("Full grid", "Grille complète"),
    line: () => tr("Wide banners, the whole library at once", "Des bannières, toute la bibliothèque d'un coup"),
  },
  shelf: {
    View: Shelf,
    group: "classic",
    lead: false,
    name: () => tr("Shelf", "Étagère"),
    line: () => tr("A row of covers, a grid standing up", "Une rangée de jaquettes, une grille debout"),
  },
  carousel: {
    View: Carousel,
    group: "classic",
    lead: true,
    name: () => tr("Carousel", "Carrousel"),
    line: () => tr("One big cover in the middle, swipe for the next", "Une grande jaquette au centre, glisse pour la suivante"),
  },
  list: {
    View: List,
    group: "classic",
    lead: false,
    name: () => tr("List", "Liste"),
    line: () => tr("One line per game, with its facts and Play", "Une ligne par jeu, ses infos et Jouer"),
  },
  cartridges: {
    View: Cartridges,
    group: "special",
    lead: false,
    name: () => tr("Cartridges", "Cartouches"),
    line: () => tr("Slide a cartridge into the console", "Glisse une cartouche dans la console"),
  },
  horizon: {
    View: Horizon,
    group: "special",
    lead: true,
    incomplete: true,
    name: () => tr("Sunrise", "Lever de soleil"),
    line: () => tr("Your game rises over the horizon", "Ton jeu se lève sur l'horizon"),
  },
  moons: {
    View: Moons,
    group: "special",
    lead: true,
    incomplete: true,
    name: () => tr("Moons", "Lunes"),
    line: () => tr("Turn the orbit around your game", "Fais tourner l'orbite autour de ton jeu"),
  },
};
