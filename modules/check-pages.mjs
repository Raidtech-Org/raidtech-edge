// Checks that each Edge's public pages follow its code: `pnpm docs:check`.
//
// For every modules/<id>/module.json it reads the clones next to this repository (X:\Dev\<repo>):
//   - the Edge's presentation repo (edgecord, raiderflare, edgeplay): CHANGELOG.md has a heading with the current
//     version, and every "X.Y.Z or newer / or later" in the README's Install section is at least the module's minHub;
//   - the catalogue (raidtech-edge-modules): modules/<id>/README.md exists and its README.md names modules/<id>;
//   - this repository's README.md names the Edge;
//   - every local file these READMEs point to (banner, GIF, MP4, screenshots, docs) exists.
// Prints what is wrong and exits 1, so a release is not called done while a page lags behind. A missing clone is a
// warning (clone it next to this repository to check it), and so is an Edge listed in UNPUBLISHED (prepared, not in
// the Store yet: its catalogue page cannot exist).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dev = path.dirname(repo);

/** Module id -> local clone of its presentation repo. Add a line when an Edge gets its own repo. */
const PAGES = { discord: "edgecord", "arc-raiders": "raiderflare", flaresync: "raiderflare", edgeplay: "edgeplay", cockpitswap: "cockpitswap", helldivers: "diverlink", jellyfin: "edgefin", "jellyfin-mpv": "edgefin", captuwured: "captuwured-edge", appswap: "appswap" };
/**
 * Edges prepared here but not in the Store yet: the catalogue has no page for them, the rest is checked. Remove the id
 * when its catalogue entry is merged (the check asks for it then).
 */
const UNPUBLISHED = new Set(["captuwured", "appswap"]);
const CATALOGUE = path.join(dev, "raidtech-edge-modules");

const errors = [];
const warnings = [];
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n") : null);
const name = (n) => (typeof n === "string" ? n : n?.en);
const cmp = (a, b) => {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};
/** The text of a "## <title>" section, up to the next "## ". */
const section = (md, title) => {
  const m = md.match(new RegExp(`^## ${title}\\b[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m"));
  return m ? m[1] : "";
};

const modulesDir = path.join(repo, "modules");
const mainReadme = read(path.join(repo, "README.md")) ?? "";
const catalogueReadme = read(path.join(CATALOGUE, "README.md"));
if (catalogueReadme === null) warnings.push(`no clone of raidtech-edge-modules at ${CATALOGUE}`);

for (const id of fs.readdirSync(modulesDir).sort()) {
  const manifest = read(path.join(modulesDir, id, "module.json"));
  if (manifest === null) continue;
  const m = JSON.parse(manifest);
  const label = `${name(m.name)} ${m.version}`;

  if (!mainReadme.includes(name(m.name))) errors.push(`${label}: README.md (this repo) never names it`);

  const inCatalogue = fs.existsSync(path.join(CATALOGUE, "modules", id));
  if (UNPUBLISHED.has(id) && catalogueReadme !== null) {
    if (inCatalogue) errors.push(`${label}: it is in the catalogue now, remove "${id}" from UNPUBLISHED (modules/check-pages.mjs)`);
    else warnings.push(`${label}: not in the Store yet, its catalogue page is not checked`);
  } else if (catalogueReadme !== null) {
    if (!catalogueReadme.includes(`modules/${id}`)) errors.push(`${label}: raidtech-edge-modules README.md has no modules/${id}`);
    if (!fs.existsSync(path.join(CATALOGUE, "modules", id, "README.md")))
      errors.push(`${label}: raidtech-edge-modules/modules/${id}/README.md is missing`);
  }

  const page = PAGES[id];
  if (!page) {
    warnings.push(`${label}: no presentation repo listed in PAGES (modules/check-pages.mjs)`);
    continue;
  }
  const dir = path.join(dev, page);
  const changelog = read(path.join(dir, "CHANGELOG.md"));
  const readme = read(path.join(dir, "README.md"));
  if (changelog === null || readme === null) {
    warnings.push(`${label}: no clone of ${page} at ${dir}`);
    continue;
  }
  const heads = changelog.split("\n").filter((l) => l.startsWith("## "));
  // A repo that holds several Edges names each one in its headings ("## RaiderFlare 1.13.1 and FlareSync 1.8.1").
  const shared = Object.values(PAGES).filter((p) => p === page).length > 1;
  const wanted = shared ? `${name(m.name)} ${m.version}` : m.version;
  if (!heads.some((h) => h.includes(wanted))) errors.push(`${label}: ${page}/CHANGELOG.md has no heading for "${wanted}"`);

  if (!m.addonOf) {
    for (const [, v] of section(readme, "Install").matchAll(/(\d+\.\d+\.\d+) or (?:newer|later)/g))
      if (cmp(v, m.minHub) < 0) errors.push(`${label}: ${page}/README.md Install says ${v}, minHub is ${m.minHub}`);
  }
}

// Every picture, video or page a README points to in its own repo exists (a renamed GIF, a still not copied).
const pagesToCheck = [repo, ...new Set(Object.values(PAGES).map((p) => path.join(dev, p)))];
for (const dir of pagesToCheck) {
  const md = read(path.join(dir, "README.md"));
  if (md === null) continue;
  const refs = [...md.matchAll(/(?:src|href)="([^"#?]+)"|\]\(([^)#?\s]+)\)/g)].map((x) => x[1] ?? x[2]);
  for (const ref of new Set(refs)) {
    if (/^[a-z]+:|^\/\//i.test(ref)) continue; // https:, mailto:, ...
    if (!fs.existsSync(path.join(dir, decodeURIComponent(ref))))
      errors.push(`${path.basename(dir)}/README.md points to ${ref}, which does not exist`);
  }
}

for (const w of warnings) console.warn(`! ${w}`);
if (errors.length) {
  console.error(errors.map((e) => `✗ ${e}`).join("\n"));
  process.exit(1);
}
console.log("✓ Edge pages, changelogs and catalogue READMEs follow the modules");
