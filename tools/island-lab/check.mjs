// Fails when the island lab lags behind the code it draws, so it is kept current instead of being rebuilt:
//  - an input of the islands' contract (IslandSpec and its parts in apps/widget/src/modules/types.ts, IslandSettings in
//    packages/protocol) not listed in covers.json, or listed but gone;
//  - an Edge of the repository giving an island (modules/<id>/ with useIsland) that the lab's screen does not load;
//  - an island style (cosmetics/<id>, target "island") missing its skin.css or icon.svg (the lab loads them).
// The styles themselves need nothing: build.mjs reads cosmetics/* and makes their controls and cases.
//
//   node tools/island-lab/check.mjs      (part of pnpm docs:check)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(root, "..", "..");
const read = (...p) => fs.readFileSync(path.join(repo, ...p), "utf8");
const problems = [];

const types = read("apps", "widget", "src", "modules", "types.ts");
const protocol = read("packages", "protocol", "src", "index.ts");
const covers = JSON.parse(fs.readFileSync(path.join(root, "covers.json"), "utf8"));

/** The body of `export interface Name {…}` (up to the closing brace at the start of a line). */
function block(src, name) {
  const start = src.indexOf(`export interface ${name} {`);
  if (start < 0) throw new Error(`island lab check: interface ${name} not found`);
  return src.slice(start, src.indexOf("\n}", start));
}
/** The fields of an interface, at its first indentation level. */
const fields = (src, name) => [...block(src, name).matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]);
/** The string literals of one field's union type. */
function literals(src, name, field) {
  const line = block(src, name).match(new RegExp(`^ {2}${field}\\??:([^;]+);`, "m"));
  return line ? [...line[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : [];
}
/** The keys of the IslandLeading union's members. */
function leadingKeys() {
  const start = types.indexOf("export type IslandLeading =");
  const body = types.slice(start, types.indexOf(";\n", start)).replace(/\/\*[\s\S]*?\*\//g, "");
  return [...new Set([...body.matchAll(/(\w+)\??:/g)].map((m) => m[1]))];
}
const priorities = () => [...types.match(/export type IslandPriority =([^;]+);/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);

const contract = {
  IslandSpec: fields(types, "IslandSpec"),
  "IslandSpec.priority": priorities(),
  "IslandSpec.tone": literals(types, "IslandSpec", "tone"),
  IslandLeading: leadingKeys(),
  IslandPerson: fields(types, "IslandPerson"),
  IslandMeter: fields(types, "IslandMeter"),
  IslandAction: fields(types, "IslandAction"),
  "IslandAction.tone": literals(types, "IslandAction", "tone"),
  IslandSettings: fields(protocol, "IslandSettings"),
};
for (const [part, names] of Object.entries(contract)) {
  if (!names.length) problems.push(`${part}: nothing read from the source (did its declaration move?)`);
  const listed = covers[part] ?? {};
  for (const n of names) if (!(n in listed)) problems.push(`${part}.${n} is new: give it a control and a case in the lab, then list it in covers.json`);
  for (const n of Object.keys(listed)) if (!names.includes(n)) problems.push(`${part}.${n} is gone from the code: drop it from the lab and covers.json`);
}

// Every Edge of the repository that gives an island is loaded by the lab's screen.
const screen = fs.readFileSync(path.join(root, "screen.tsx"), "utf8");
for (const id of fs.readdirSync(path.join(repo, "modules"))) {
  const dir = path.join(repo, "modules", id);
  if (!fs.statSync(dir).isDirectory() || !fs.existsSync(path.join(dir, "module.json"))) continue;
  const gives = fs
    .readdirSync(dir)
    .filter((f) => /\.tsx?$/.test(f))
    .some((f) => /\buseIsland\b|\bIsland\s*[:,]/.test(fs.readFileSync(path.join(dir, f), "utf8")));
  if (gives && !screen.includes(`modules/${id}/view.ts`))
    problems.push(`modules/${id} gives an island the lab does not show: load it in screen.tsx (its data in the fake hub, its states in scenario.ts and lab.tsx)`);
}

// Every island style has what the lab loads.
for (const id of fs.readdirSync(path.join(repo, "cosmetics"))) {
  const file = path.join(repo, "cosmetics", id, "manifest.json");
  if (!fs.existsSync(file)) continue;
  const m = JSON.parse(fs.readFileSync(file, "utf8"));
  if (m.target !== "island") continue;
  for (const f of [m.style ?? "skin.css", m.icon ?? "icon.svg"])
    if (!fs.existsSync(path.join(repo, "cosmetics", id, f))) problems.push(`cosmetics/${id}: ${f} missing (the lab loads it)`);
}

if (problems.length) {
  console.error(`island lab out of date (tools/island-lab/README.md, "Keeping it current"):\n  - ${problems.join("\n  - ")}`);
  process.exit(1);
}
console.log(`island lab current: ${Object.values(contract).flat().length} inputs covered`);
