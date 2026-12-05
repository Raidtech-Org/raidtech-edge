// The eight views, in VIEW_IDS order: their component, their group on the Settings page, whether the shell puts the
// lead game first for them, their name and one line on what they are.
import type { ComponentType } from "preact";
import { tr } from "../../../apps/widget/src/i18n.ts";
import type { ViewId } from "../types.ts";
import { Cartridges } from "./Cartridges.tsx";
import { Carousel } from "./Carousel.tsx";
import { Featured } from "./Featured.tsx";
import { Grid } from "./Grid.tsx";
import { Horizon } from "./Horizon.tsx";
import { List } from "./List.tsx";
import { Shelf } from "./Shelf.tsx";
import type { ViewProps } from "./types.ts";

export interface ViewEntry {
  View: ComponentType<ViewProps>;
  group: "classic" | "creative";
  /** The shell passes `leadFirst(list, runningId, hiddenTab)` (running, else last played, first). */
  lead: boolean;
  name(): string;
  line(): string;
}

// Views not built yet show the shelf.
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
    group: "creative",
    lead: false,
    name: () => tr("Cartridges", "Cartouches"),
    line: () => tr("Slide a cartridge into the console", "Glisse une cartouche dans la console"),
  },
  horizon: {
    View: Horizon,
    group: "creative",
    lead: true,
    name: () => tr("Horizon", "Horizon"),
    line: () => tr("Games orbit a planet, the top one is picked", "Les jeux en orbite, celui du sommet est choisi"),
  },
  moons: {
    View: Shelf,
    group: "creative",
    lead: true,
    name: () => tr("Moons", "Lunes"),
    line: () => tr("Turn the orbit around your game", "Fais tourner l'orbite autour de ton jeu"),
  },
};
