// Makes modules/helldivers/planets.json, the planet names DiverLink ships: index -> [English, French, sector].
// Source: helldivers-2/json (planets/planets.json, the game's own names in every language, upper case).
// The hub also downloads that file once a day, so a planet added by a game update gets its name without a release;
// run this again before a release to ship the newest list.
//
//   node modules/tools/hd2-planets.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compactPlanets } from "../helldivers/names.ts";

const SRC = "https://raw.githubusercontent.com/helldivers-2/json/master/planets/planets.json";
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "helldivers", "planets.json");

const r = await fetch(SRC);
if (!r.ok) throw new Error(`${SRC}: ${r.status}`);
const table = compactPlanets(await r.json());
fs.writeFileSync(out, JSON.stringify(table, null, 0).replace(/\],"/g, '],\n"') + "\n");
console.log(`${Object.keys(table).length} planets -> ${path.relative(process.cwd(), out)}`);
