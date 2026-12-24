// Planet names: the game writes them in upper case ("BAIE DE MATAR"); DiverLink shows them in title case, with the
// small words of each language kept small ("Baie de Matar", "Angel's Venture"). Shared by the hub (the daily update of
// the list) and modules/tools/hd2-planets.mjs (the list shipped).

/** index -> [English, French, sector]. */
export type PlanetTable = Record<string, [string, string, string]>;

const SMALL = new Set(["de", "du", "des", "la", "le", "les", "et", "of", "the", "and", "d", "l", "à", "aux", "en"]);

/** "BAIE DE MATAR" -> "Baie de Matar"; "NIVEL 43" -> "Nivel 43"; "RD-4" -> "RD-4"; "X-45" -> "X-45". */
export function titleCase(name: string): string {
  const words = name.trim().toLowerCase().split(/\s+/);
  return words
    .map((w, i) =>
      w
        // Each part after a hyphen or an apostrophe ("d'ange", "charbal-vii") is a word of its own.
        .split(/([-'’])/)
        .map((part, j, parts) => {
          if (!part || /^[-'’]$/.test(part)) return part;
          if ((i > 0 || j > 0) && SMALL.has(part) && parts[j + 1] !== "-") return part;
          // Roman numerals and short letter codes stay upper case (IV, VII, RD, X, K).
          if (/^(?=[ivxlc]+$)[ivxlc]{1,5}$/.test(part) && (i > 0 || j > 0)) return part.toUpperCase();
          if (/^[a-z]{1,2}$/.test(part) && parts.length > 1 && j === 0 && !SMALL.has(part)) return part.toUpperCase();
          return part.charAt(0).toUpperCase() + part.slice(1);
        })
        .join(""),
    )
    .join(" ")
    // A letter after an apostrophe in English stays small ("Angel's").
    .replace(/(\w)'S\b/g, "$1's");
}

interface RawPlanet {
  name?: string;
  sector?: string;
  names?: Record<string, string>;
}

/** helldivers-2/json's planets.json -> the compact table (names in title case). */
export function compactPlanets(raw: Record<string, RawPlanet>): PlanetTable {
  const table: PlanetTable = {};
  for (const [index, p] of Object.entries(raw)) {
    if (!/^\d{1,4}$/.test(index) || typeof p?.name !== "string") continue;
    const en = titleCase(p.names?.["en-US"] ?? p.name);
    const fr = p.names?.["fr-FR"] ? titleCase(p.names["fr-FR"]) : en;
    table[index] = [en, fr, typeof p.sector === "string" ? p.sector : ""];
  }
  return table;
}
