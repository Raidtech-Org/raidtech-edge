import { useEffect, useState } from "preact/hooks";
import {
  STORE_ID,
  STYLE_SLOTS,
  stylesReplaced,
  wearStyle,
  type CatalogItem,
  type ChangelogEntry,
  type CosmeticTarget,
  type PackageInfo,
  type StoreJob,
  type StoreState,
  type StyleInfo,
  type StyleSlot,
} from "@raidtech/protocol";
import { HUB_HTTP, hub } from "../../hub.ts";
import { locale, tr } from "../../i18n.ts";
import { CheckIcon, CloseIcon, DownloadIcon, GridIcon, ReloadIcon, TrashIcon, VerifiedIcon } from "../../icons.tsx";
import { localText, useStoreState } from "../../packages.ts";
import { notesBetween, storeUpdates, updatableNow } from "../../storeUpdates.ts";
import { useNav } from "../../shell/nav.ts";
import { requestAddonTab } from "../../addons.ts";
import { saveIslandSettings, useIslandStore } from "../../islands/store.ts";
import { useModules } from "../registry.ts";
import type { WidgetModule } from "../types.ts";
import "./store.css";

type Tab = "discover" | "addons" | "styles" | "installed" | "updates";

/** What styles dress, as the Styles tab's filters (one for now; the dock, home… later). */
const STYLE_TARGETS: { id: CosmeticTarget; name(): string }[] = [{ id: "island", name: () => "Edge Island" }];

const slotName = (s: StyleSlot | undefined) =>
  ({ shape: tr("Shape", "Forme"), material: tr("Material", "Matière"), effect: tr("Effect", "Effet") })[s ?? "material"];

/** The Edge Islands' default look, as a style's icon: a pill. */
function IslandIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="2.5" y="8" width="19" height="8" rx="4" />
      <circle cx="7" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <path d="M11 12h6" />
    </svg>
  );
}

/** How a style is worn from its card: on, off, and what putting it on would take off. */
interface Wear {
  worn: boolean;
  onWear(): void;
  /** Absent: it cannot be taken off alone (the default look). */
  onTakeOff?(): void;
  /** Names of the styles worn that it replaces (same slot, or a conflict). */
  replaces?: string[];
}

/** Wear a style, or the mark of one worn (the selection recipe): a tap on it takes it off. */
function WearButton({ worn, onWear, onTakeOff }: Wear) {
  if (worn && !onTakeOff)
    return (
      <span class="store-btn worn">
        <CheckIcon />
        {tr("Active", "Activé")}
      </span>
    );
  return worn ? (
    <button class="store-btn worn" onClick={(e) => (e.stopPropagation(), onTakeOff!())} aria-label={tr("Active: tap to turn it off", "Activé : touche pour le désactiver")}>
      <CheckIcon />
      {tr("Active", "Activé")}
    </button>
  ) : (
    <button class="store-btn" onClick={(e) => (e.stopPropagation(), onWear())}>
      {tr("Activate", "Activer")}
    </button>
  );
}

/** Under a style not worn: the ones wearing it would take off. */
const replacesText = (names: string[]) => tr(`Replaces ${names.join(", ")}`, `Remplace ${names.join(", ")}`);
type Action = "check" | "install" | "uninstall" | "erase-data";

/** The catalogue is read again when the Store opens if the last read is older than this. */
const STALE_MS = 10 * 60 * 1000;

/**
 * Updates started from the Store (id -> version before), then the ones done whose notes are still to show.
 * In sessionStorage: an updated Edge reloads the whole page (packages.ts), which comes back on the Store.
 */
const UPDATES_KEY = "raidtech:store-updates";
type WhatsNewEntry = { id: string; from: string };
const savedUpdates = (() => {
  try {
    const o = JSON.parse(sessionStorage.getItem(UPDATES_KEY) ?? "{}") as { updating?: Record<string, string>; whatsNew?: WhatsNewEntry[] };
    return { updating: o.updating ?? {}, whatsNew: Array.isArray(o.whatsNew) ? o.whatsNew : [] };
  } catch {
    return { updating: {}, whatsNew: [] };
  }
})();
const updating = new Map<string, string>(Object.entries(savedUpdates.updating));
let whatsNewQueue: WhatsNewEntry[] = savedUpdates.whatsNew;
const saveUpdates = () => {
  try {
    sessionStorage.setItem(UPDATES_KEY, JSON.stringify({ updating: Object.fromEntries(updating), whatsNew: whatsNewQueue }));
  } catch {
    /* ignore */
  }
};

/** What changed, version by version, newest first. */
function ChangeNotes({ entries }: { entries: ChangelogEntry[] }) {
  return (
    <div class="store-changes">
      {entries.map((e) => (
        <div key={e.version} class="store-changes-version">
          <strong>v{e.version}</strong>
          <ul>
            {e.notes.map((n, i) => (
              <li key={i}>{localText(n)}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Shown once an update started from the Store is installed: what the new version brings. */
function WhatsNew({ item, from, onClose, open }: { item: CatalogItem; from: string; onClose(): void; open(id: string): void }) {
  const entries = notesBetween(item.changelog, item.version, from);
  return (
    <div class="store-sheet-backdrop" onClick={onClose}>
      <div class="store-sheet" role="dialog" aria-label={tr("What's new", "Nouveautés")} onClick={(e) => e.stopPropagation()}>
        <button class="store-sheet-close" onClick={onClose} aria-label={tr("Close", "Fermer")}>
          <CloseIcon />
        </button>
        <div class="store-sheet-head">
          <ItemIcon src={item.icon} />
          <div>
            <h2>{tr(`${localText(item.name)} is up to date`, `${localText(item.name)} est à jour`)}</h2>
            <div class="store-meta">
              <span>
                {from} → {item.version}
              </span>
            </div>
          </div>
        </div>
        {entries.length ? (
          <div class="store-addons">
            <h3>{tr("What's new", "Nouveautés")}</h3>
            <ChangeNotes entries={entries} />
          </div>
        ) : (
          <p class="store-note">{tr("No notes for this version", "Pas de notes pour cette version")}</p>
        )}
        <div class="store-sheet-actions">
          <button class="store-btn primary" onClick={() => open(item.id)}>
            {tr("Open", "Ouvrir")}
          </button>
          <button class="store-btn" onClick={onClose}>
            {tr("Close", "Fermer")}
          </button>
        </div>
      </div>
    </div>
  );
}

const sizeText = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} ${tr("KB", "Ko")}`
    : `${(bytes / 1024 / 1024).toLocaleString(locale(), { maximumFractionDigits: 1 })} ${tr("MB", "Mo")}`;

function act(action: Action, id: string | undefined, toast: (t: string, k?: "info" | "error") => void) {
  return hub
    .request<StoreState | null>(STORE_ID, action, id ? { id } : undefined, action === "check" ? 30_000 : 20_000)
    .catch((e: Error) => {
      toast(e.message, "error");
      return null;
    });
}

/** A two-step button for what cannot be undone at once: the first tap asks, the second does it. */
function useConfirm() {
  const [armed, setArmed] = useState<string>();
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(undefined), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return {
    armed,
    tap(key: string, run: () => void) {
      if (armed === key) {
        setArmed(undefined);
        run();
      } else setArmed(key);
    },
  };
}

function ItemIcon({ src, Fallback }: { src?: string; Fallback?: () => preact.JSX.Element }) {
  const [broken, setBroken] = useState(false);
  const Icon = Fallback ?? GridIcon;
  return (
    <span class="store-icon">
      {src && !broken ? <img src={`${HUB_HTTP}${src}`} alt="" draggable={false} onError={() => setBroken(true)} /> : <Icon />}
    </span>
  );
}

/**
 * The main button of a catalogue module: install, update, open, or the progress of what is running.
 * quiet: in a grid or a list of several, Install and Update stay neutral (violet only for one action per screen).
 */
function PrimaryButton({
  item,
  job,
  quiet,
  wear,
  onInstall,
  onOpen,
}: {
  item: CatalogItem;
  job?: StoreJob;
  quiet?: boolean;
  /** A style: once installed, worn rather than opened. */
  wear?: Wear;
  onInstall(): void;
  onOpen(): void;
}) {
  const main = quiet ? "store-btn" : "store-btn primary";
  if (job?.phase === "downloading") {
    const pct = Math.round((job.progress ?? 0) * 100);
    return (
      <span class="store-btn busy" style={{ "--p": `${pct}%` }}>
        <span>{tr(`Downloading ${pct} %`, `Téléchargement ${pct} %`)}</span>
      </span>
    );
  }
  if (job?.phase === "installing") return <span class="store-btn busy indeterminate"><span>{tr("Installing…", "Installation…")}</span></span>;
  if (job?.phase === "removing") return <span class="store-btn busy indeterminate"><span>{tr("Removing…", "Suppression…")}</span></span>;
  if (!item.compatible) return <span class="store-btn off">{tr("Not compatible", "Incompatible")}</span>;
  if (item.installed && item.update)
    return (
      <button class={main} onClick={(e) => (e.stopPropagation(), onInstall())}>
        <DownloadIcon />
        {tr("Update", "Mettre à jour")}
      </button>
    );
  if (item.installed && wear) return <WearButton {...wear} />;
  if (item.installed)
    return (
      <button class="store-btn" onClick={(e) => (e.stopPropagation(), onOpen())}>
        {tr("Open", "Ouvrir")}
      </button>
    );
  return (
    <button class={main} onClick={(e) => (e.stopPropagation(), onInstall())}>
      <DownloadIcon />
      {tr("Install", "Installer")}
    </button>
  );
}

function Badge({ item }: { item: CatalogItem }) {
  return item.verified ? (
    <span class="store-verified">
      <VerifiedIcon />
      {tr("Verified", "Vérifié")}
    </span>
  ) : (
    <span class="store-community">{tr("Community", "Communauté")}</span>
  );
}

/** One add-on in its parent's card: greyed with its reason while it cannot be installed (parent missing or too old). */
function AddonRow({ item, job, run, open }: { item: CatalogItem; job?: StoreJob; run(a: Action, id: string): void; open(id: string): void }) {
  const confirm = useConfirm();
  const busy = !!job && job.phase !== "error";
  const detail = !item.compatible && item.reason ? item.reason : localText(item.description) || `v${item.version}`;
  return (
    <div class={`store-row${item.compatible ? "" : " off"}${job?.phase === "error" ? " error" : ""}`}>
      <ItemIcon src={item.icon} />
      <div class="store-row-text">
        <strong>{localText(item.name)}</strong>
        <small>{job?.phase === "error" ? job.message : detail}</small>
      </div>
      <div class="store-row-actions">
        <PrimaryButton item={item} job={job} quiet onInstall={() => run("install", item.id)} onOpen={() => open(item.id)} />
        {item.installed && !busy && (
          <button class={`store-btn${confirm.armed === "uninstall" ? " danger" : ""}`} onClick={() => confirm.tap("uninstall", () => run("uninstall", item.id))} aria-label={tr("Uninstall", "Désinstaller")}>
            <TrashIcon />
            {confirm.armed === "uninstall" ? tr("Tap again", "Touche encore") : ""}
          </button>
        )}
      </div>
    </div>
  );
}

/** Full card of a module: what it does, its version, size, the actions, and its add-ons. */
function Sheet({
  item,
  job,
  jobs,
  addons,
  dataKept,
  parentName,
  wear,
  onClose,
  run,
  open,
}: {
  item: CatalogItem;
  job?: StoreJob;
  wear?: Wear;
  jobs: Map<string, StoreJob>;
  addons: CatalogItem[];
  dataKept: boolean;
  /** For an add-on: the name of the Edge it plugs into. */
  parentName?: string;
  onClose(): void;
  run(a: Action, id: string): void;
  open(id: string): void;
}) {
  const confirm = useConfirm();
  const busy = !!job && job.phase !== "error";
  // An update lists every version it brings; otherwise the notes of the current version.
  const changes = item.update ? notesBetween(item.changelog, item.version, item.installed) : notesBetween(item.changelog, item.version);
  return (
    <div class="store-sheet-backdrop" onClick={onClose}>
      <div class="store-sheet" role="dialog" aria-label={localText(item.name)} onClick={(e) => e.stopPropagation()}>
        <button class="store-sheet-close" onClick={onClose} aria-label={tr("Close", "Fermer")}>
          <CloseIcon />
        </button>
        <div class="store-sheet-head">
          <ItemIcon src={item.icon} />
          <div>
            <h2>{localText(item.name)}</h2>
            <div class="store-meta">
              <Badge item={item} />
              {parentName && <span>{tr(`Add-on of ${parentName}`, `Add-on de ${parentName}`)}</span>}
              {item.kind === "cosmetic" && <span>{tr(`Style · ${slotName(item.slot)}`, `Style · ${slotName(item.slot)}`)}</span>}
              {item.author && <span>{tr(`by ${item.author}`, `par ${item.author}`)}</span>}
              <span>v{item.version}</span>
              <span>{sizeText(item.size)}</span>
            </div>
          </div>
        </div>
        {item.description && <p class="store-desc">{localText(item.description)}</p>}
        {changes.length > 0 && (
          <div class="store-addons">
            <h3>{item.update ? tr(`What's new since version ${item.installed}`, `Nouveautés depuis la version ${item.installed}`) : tr("What's new", "Nouveautés")}</h3>
            <ChangeNotes entries={changes} />
          </div>
        )}
        {item.installed && (
          <p class="store-note">
            {item.update && item.kind === "cosmetic"
              ? tr(`Version ${item.installed} installed`, `Version ${item.installed} installée`)
              : item.update
              ? tr(`Version ${item.installed} installed. Your settings are kept by the update.`, `Version ${item.installed} installée. Tes réglages sont gardés par la mise à jour.`)
              : tr(`Installed (version ${item.installed})`, `Installé (version ${item.installed})`)}
          </p>
        )}
        {!item.installed && dataKept && (
          <p class="store-note">{tr("Your settings from the last install are still on the PC: they come back if you install it", "Tes réglages de la dernière installation sont encore sur le PC : tu les retrouves en l'installant")}</p>
        )}
        {!item.compatible && item.reason && <p class="store-note warn">{item.reason}</p>}
        {job?.phase === "error" && <p class="store-note error">{job.message}</p>}
        {item.installed && !item.update && wear && !wear.worn && !!wear.replaces?.length && <p class="store-note">{replacesText(wear.replaces)}</p>}
        <div class="store-sheet-actions">
          <PrimaryButton item={item} job={job} wear={wear} onInstall={() => run("install", item.id)} onOpen={() => open(item.id)} />
          {item.installed && !busy && (
            <button class={`store-btn${confirm.armed === "uninstall" ? " danger" : ""}`} onClick={() => confirm.tap("uninstall", () => run("uninstall", item.id))}>
              <TrashIcon />
              {confirm.armed === "uninstall" ? tr("Tap again to uninstall", "Touche encore pour désinstaller") : tr("Uninstall", "Désinstaller")}
            </button>
          )}
          {!item.installed && dataKept && !busy && (
            <button class={`store-btn${confirm.armed === "erase" ? " danger" : ""}`} onClick={() => confirm.tap("erase", () => run("erase-data", item.id))}>
              <TrashIcon />
              {confirm.armed === "erase" ? tr("Tap again: erase for good", "Touche encore : effacer pour de bon") : tr("Erase its settings", "Effacer ses réglages")}
            </button>
          )}
        </div>
        {item.installed && !busy && item.kind !== "cosmetic" && <p class="store-fine">{tr("Uninstalling keeps its settings on the PC", "Désinstaller garde ses réglages sur le PC")}</p>}
        {addons.length > 0 && (
          <div class="store-addons">
            <h3>{tr("Add-ons", "Add-ons")}</h3>
            {addons.map((a) => (
              <AddonRow key={a.id} item={a} job={jobs.get(a.id)} run={run} open={open} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Card({
  item,
  job,
  parentName,
  wear,
  onOpen,
  run,
  open,
}: {
  item: CatalogItem;
  job?: StoreJob;
  /** For an add-on: the name of the Edge it plugs into. */
  parentName?: string;
  wear?: Wear;
  onOpen(): void;
  run(a: Action, id: string): void;
  open(id: string): void;
}) {
  const replaces = item.installed && !item.update && wear && !wear.worn && wear.replaces?.length ? replacesText(wear.replaces) : "";
  return (
    <div class={`store-card${wear?.worn ? " worn" : ""}`} role="button" tabIndex={0} onClick={onOpen}>
      <div class="store-card-top">
        <ItemIcon src={item.icon} />
        <div class="store-card-title">
          <strong>{localText(item.name)}</strong>
          <Badge item={item} />
          {parentName && <span class="store-card-parent">{tr(`Add-on of ${parentName}`, `Add-on de ${parentName}`)}</span>}
          {item.kind === "cosmetic" && <span class="store-card-parent">{slotName(item.slot)}</span>}
        </div>
      </div>
      <p>{parentName && !item.compatible && item.reason ? <span class="store-card-reason">{item.reason}</span> : localText(item.description)}</p>
      <div class="store-card-bottom">
        {job?.phase === "error" ? (
          <span class="store-card-error">{tr("Failed: tap for details", "Échec : touche pour le détail")}</span>
        ) : (
          <span class="store-card-hint">{replaces}</span>
        )}
        <PrimaryButton item={item} job={job} quiet wear={wear} onInstall={() => run("install", item.id)} onOpen={() => open(item.id)} />
      </div>
    </div>
  );
}

/** A style with no catalogue entry: the default look, or one installed from a local folder. */
function SkinCard({ icon, name, slot, detail, error, wear }: { icon: preact.ComponentChildren; name: string; slot?: string; detail: string; error?: string; wear: Wear }) {
  return (
    <div class={`store-card${wear.worn ? " worn" : ""}`}>
      <div class="store-card-top">
        {icon}
        <div class="store-card-title">
          <strong>{name}</strong>
          {slot && <span class="store-card-parent">{slot}</span>}
        </div>
      </div>
      <p>{error ? <span class="store-card-reason">{error}</span> : detail}</p>
      <div class="store-card-bottom">
        <span class="store-card-hint">{!wear.worn && wear.replaces?.length ? replacesText(wear.replaces) : ""}</span>
        {!error && <WearButton {...wear} />}
      </div>
    </div>
  );
}

/** One line of the Installed tab. */
function Row({
  icon,
  name,
  detail,
  error,
  addon,
  children,
}: {
  icon: preact.ComponentChildren;
  name: string;
  detail: string;
  error?: string;
  /** An add-on, shown under its parent. */
  addon?: boolean;
  children?: preact.ComponentChildren;
}) {
  return (
    <div class={`store-row${addon ? " addon" : ""}${error ? " error" : ""}`}>
      {icon}
      <div class="store-row-text">
        <strong>{name}</strong>
        <small>{error ?? detail}</small>
      </div>
      <div class="store-row-actions">{children}</div>
    </div>
  );
}

export function StoreView() {
  const s = useStoreState();
  const { all: ordered } = useModules();
  const { go, toast } = useNav();
  const [tab, setTab] = useState<Tab>("discover");
  const [sheet, setSheet] = useState<string>();
  const [whatsNew, setWhatsNew] = useState(whatsNewQueue);
  const confirm = useConfirm();

  const catalog = s.catalog;
  const items = catalog?.modules ?? [];
  // Discover lists the Edges; add-ons have their own tab (and are on their parent's card, under it in Installed).
  // Styles (kind "cosmetic") are not Edges: they get their own tab.
  const topItems = items.filter((m) => !m.addonOf && m.kind !== "cosmetic");
  const addonItems = items.filter((m) => m.addonOf);
  const jobs = new Map((s.jobs ?? []).map((j) => [j.id, j]));
  // Add-on updates are listed too, each right after its parent: the Store's red dot counts the same list.
  const updates = storeUpdates(items);
  const updateAll = updatableNow(updates, (id) => jobs.has(id));
  const packages = s.packages;
  const nameOf = (id: string) => {
    const m = items.find((x) => x.id === id) ?? packages.find((x) => x.id === id);
    return (m && localText(m.name)) || id;
  };
  const addonsOf = (id: string) => packages.filter((p) => p.addonOf === id);
  // An add-on whose parent is not installed (should not happen: it leaves with it) stays visible at the top level.
  // Styles are listed too (Open leads to the Styles tab), so a local one can be removed here.
  const topPackages = packages.filter((p) => !p.addonOf || !packages.some((x) => x.id === p.addonOf));
  const builtins = ordered.filter((m) => m.source === "builtin");
  // Styles of the target picked: the catalogue's, then those installed from a local folder, each group in slot order.
  // Those worn count only while installed and working.
  const [target, setTarget] = useState<CosmeticTarget>("island");
  const { settings: islands } = useIslandStore();
  const bySlot = <T extends { slot?: StyleSlot }>(a: T, b: T) => STYLE_SLOTS.indexOf(a.slot ?? "material") - STYLE_SLOTS.indexOf(b.slot ?? "material");
  const ofTarget = (x: { kind?: string; target?: CosmeticTarget }) => x.kind === "cosmetic" && (x.target ?? "island") === target;
  // The slot of the version installed wins (a catalogue entry may be older or newer).
  const skinItems = items
    .filter(ofTarget)
    .map((m) => {
      const p = packages.find((x) => x.id === m.id);
      return p && p.slot !== m.slot ? { ...m, slot: p.slot } : m;
    })
    .sort(bySlot);
  const localSkins = packages.filter((p) => ofTarget(p) && !skinItems.some((m) => m.id === p.id)).sort(bySlot);
  const known: StyleInfo[] = packages.filter((p) => p.kind === "cosmetic" && !p.error);
  const worn = islands.skins.filter((id) => known.some((p) => p.id === id));
  const wornHere = worn.filter((id) => known.some((p) => p.id === id && (p.target ?? "island") === target));
  const saveSkins = (skins: string[]) => void saveIslandSettings({ skins }).catch((e: Error) => toast(e.message, "error"));
  const takeOff = (id: string) => saveSkins(worn.filter((w) => w !== id));
  const wearOf = (id: string): Wear => ({
    worn: worn.includes(id),
    onWear: () => saveSkins(wearStyle(worn, id, known)),
    onTakeOff: () => takeOff(id),
    replaces: stylesReplaced(worn, id, known).map(nameOf),
  });
  const isSkin = (id: string) => items.some((m) => m.id === id && m.kind === "cosmetic") || packages.some((p) => p.id === id && p.kind === "cosmetic");
  const run = (a: Action, id: string) => {
    const m = items.find((x) => x.id === id);
    // A style worn leaves: taken off, the others stay.
    if (a === "uninstall" && islands.skins.includes(id)) takeOff(id);
    // An update: its notes are shown once it is installed.
    if (a === "install" && m?.installed && m.update) {
      updating.set(id, m.installed);
      saveUpdates();
    }
    void act(a, id, toast);
  };

  // An update started here is done (the new version is installed): queue its notes. Failed or removed: forget it.
  useEffect(() => {
    if (!items.length) return; // the catalogue is not here yet (page just loaded)
    // Notes of a module that left the catalogue would block the ones after it.
    const kept = whatsNewQueue.filter((w) => items.some((x) => x.id === w.id));
    let queued = kept.length !== whatsNewQueue.length;
    whatsNewQueue = kept;
    for (const [id, from] of updating) {
      const m = items.find((x) => x.id === id);
      const job = jobs.get(id);
      if (!m || job?.phase === "error") updating.delete(id);
      else if (job) continue; // still downloading or installing (installed is gone meanwhile)
      else if (m.installed === m.version) {
        updating.delete(id);
        whatsNewQueue = [...whatsNewQueue.filter((w) => w.id !== id), { id, from }];
        queued = true;
      } else if (!m.installed) updating.delete(id);
    }
    saveUpdates();
    if (queued) setWhatsNew(whatsNewQueue);
  }, [s]);
  const closeWhatsNew = () => {
    whatsNewQueue = whatsNewQueue.slice(1);
    saveUpdates();
    setWhatsNew(whatsNewQueue);
  };
  /** Opens a module; an add-on opens its parent on the add-on's tab. */
  const open = (id: string) => {
    // A style is no Edge to open: its place is the Styles tab.
    if (isSkin(id)) {
      setSheet(undefined);
      setTab("styles");
      return;
    }
    const parent = items.find((m) => m.id === id)?.addonOf ?? packages.find((p) => p.id === id)?.addonOf;
    if (parent) requestAddonTab(parent, id);
    go(parent ?? id);
  };

  // Opening the Store reads the catalogue again when it is old.
  useEffect(() => {
    if (!catalog?.checking && (!catalog?.checkedAt || Date.now() - catalog.checkedAt > STALE_MS)) void act("check", undefined, toast);
  }, []);

  let status: string;
  if (catalog?.checking) status = tr("Reading the store…", "Lecture du store…");
  else if (catalog?.error) status = catalog.error;
  else if (catalog?.checkedAt)
    status = tr(
      `Catalog read at ${new Date(catalog.checkedAt).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}`,
      `Catalogue lu à ${new Date(catalog.checkedAt).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}`,
    );
  else status = tr("Not read yet", "Pas encore lu");

  const sheetItem = sheet ? items.find((m) => m.id === sheet) : undefined;
  // One at a time, over the sheet; one whose module left the catalogue is skipped.
  const whatsNewItem = whatsNew[0] && items.find((m) => m.id === whatsNew[0]!.id);
  const iconOf = (m: WidgetModule) => (
    <span class="store-icon">
      {m.art ? <m.art /> : <m.icon />}
    </span>
  );
  const pkgIcon = (p: PackageInfo) => {
    const m = ordered.find((x) => x.id === p.id);
    return m ? iconOf(m) : <ItemIcon src={p.icon} />;
  };

  return (
    <div class="store">
      <header class="store-head">
        <h1>{tr("Store", "Store")}</h1>
        <div class="store-tabs" role="tablist">
          <button role="tab" aria-selected={tab === "discover"} class={tab === "discover" ? "on" : ""} onClick={() => setTab("discover")}>
            {tr("Discover", "Découvrir")}
          </button>
          <button role="tab" aria-selected={tab === "addons"} class={tab === "addons" ? "on" : ""} onClick={() => setTab("addons")}>
            {tr("Add-ons", "Add-ons")}
          </button>
          <button role="tab" aria-selected={tab === "styles"} class={tab === "styles" ? "on" : ""} onClick={() => setTab("styles")}>
            {tr("Styles", "Styles")}
          </button>
          <button role="tab" aria-selected={tab === "installed"} class={tab === "installed" ? "on" : ""} onClick={() => setTab("installed")}>
            {tr("Installed", "Installés")}
          </button>
          <button role="tab" aria-selected={tab === "updates"} class={tab === "updates" ? "on" : ""} onClick={() => setTab("updates")}>
            {tr("Updates", "Mises à jour")}
            {updates.length > 0 && <em>{updates.length}</em>}
          </button>
        </div>
        <span class={`store-status${catalog?.error ? " error" : ""}`}>{status}</span>
        <button class="store-refresh" disabled={catalog?.checking} onClick={() => act("check", undefined, toast)} aria-label={tr("Read the store again", "Relire le store")}>
          <ReloadIcon />
        </button>
      </header>

      {tab === "discover" && (
        <div class="store-grid">
          {topItems.map((m) => (
            <Card key={m.id} item={m} job={jobs.get(m.id)} onOpen={() => setSheet(m.id)} run={run} open={open} />
          ))}
          {!topItems.length && (
            <p class="store-empty">
              {catalog?.checking
                ? tr("Reading the store…", "Lecture du store…")
                : catalog?.error
                  ? tr("The store cannot be read right now. Check the PC's internet connection.", "Le store ne peut pas être lu pour l'instant. Vérifie la connexion internet du PC.")
                  : tr("No Edge in the Store yet", "Aucun Edge dans le Store pour l'instant")}
            </p>
          )}
        </div>
      )}

      {tab === "addons" && (
        <div class="store-grid">
          {addonItems.map((m) => (
            <Card key={m.id} item={m} job={jobs.get(m.id)} parentName={nameOf(m.addonOf!)} onOpen={() => setSheet(m.id)} run={run} open={open} />
          ))}
          {!addonItems.length && (
            <p class="store-empty">
              {catalog?.checking
                ? tr("Reading the store…", "Lecture du store…")
                : catalog?.error
                  ? tr("The store cannot be read right now. Check the PC's internet connection.", "Le store ne peut pas être lu pour l'instant. Vérifie la connexion internet du PC.")
                  : tr("No add-on in the Store yet", "Aucun add-on dans le Store pour l'instant")}
            </p>
          )}
        </div>
      )}

      {tab === "styles" && (
        <div class="store-styles">
          <div class="store-filters" role="radiogroup" aria-label={tr("What the styles dress", "Ce que les styles habillent")}>
            {STYLE_TARGETS.map((t) => (
              <button key={t.id} role="radio" aria-checked={target === t.id} class={target === t.id ? "on" : ""} onClick={() => setTarget(t.id)}>
                {t.name()}
              </button>
            ))}
            <span class="store-filters-note">{tr("One style per kind (shape, material, effect): they add up", "Un style par type (forme, matière, effet) : ils se cumulent")}</span>
          </div>
          <div class="store-grid">
            <SkinCard
              icon={
                <span class="store-icon">
                  <IslandIcon />
                </span>
              }
              name={tr("Default", "Par défaut")}
              detail={tr("The Edge Islands' own look: black pill, calm. Takes every style off", "L'apparence d'origine des Edge Islands : pilule noire, calme. Retire tous les styles")}
              wear={{ worn: !wornHere.length, onWear: () => saveSkins(worn.filter((id) => !wornHere.includes(id))) }}
            />
            {skinItems.map((m) => (
              <Card key={m.id} item={m} job={jobs.get(m.id)} wear={wearOf(m.id)} onOpen={() => setSheet(m.id)} run={run} open={open} />
            ))}
            {localSkins.map((p) => (
              <SkinCard
                key={p.id}
                icon={<ItemIcon src={p.icon} />}
                name={localText(p.name) || p.id}
                slot={slotName(p.slot)}
                detail={`v${p.version} · ${tr("local folder", "dossier local")}`}
                error={p.error}
                wear={wearOf(p.id)}
              />
            ))}
            {!skinItems.length && !localSkins.length && (
              <p class="store-empty">
                {catalog?.checking
                  ? tr("Reading the store…", "Lecture du store…")
                  : catalog?.error
                    ? tr("The store cannot be read right now. Check the PC's internet connection.", "Le store ne peut pas être lu pour l'instant. Vérifie la connexion internet du PC.")
                    : tr("No style in the Store yet", "Aucun style dans le Store pour l'instant")}
              </p>
            )}
          </div>
        </div>
      )}

      {tab === "installed" && (
        <div class="store-list">
          {builtins.map((m) => (
            <Row key={m.id} icon={iconOf(m)} name={m.name} detail={tr("Built in", "Intégré")}>
              {m.id !== "store" && (
                <button class="store-btn" onClick={() => go(m.id)}>
                  {tr("Open", "Ouvrir")}
                </button>
              )}
            </Row>
          ))}
          {topPackages.flatMap((top) => [top, ...addonsOf(top.id)]).map((p) => {
            const item = items.find((m) => m.id === p.id);
            const job = jobs.get(p.id);
            const key = `uninstall:${p.id}`;
            return (
              <Row
                key={p.id}
                addon={!topPackages.includes(p)}
                icon={pkgIcon(p)}
                name={localText(p.name) || p.id}
                detail={[p.kind === "cosmetic" ? tr(`Edge Island style · ${slotName(p.slot)}`, `Style d'Edge Island · ${slotName(p.slot)}`) : "", `v${p.version}`, p.source === "store" ? tr("from the store", "depuis le store") : tr("local folder", "dossier local")].filter(Boolean).join(" · ")}
                error={job?.phase === "error" ? job.message : p.error}
              >
                {item?.update && !job && (
                  <button class="store-btn" onClick={() => run("install", p.id)}>
                    {tr("Update", "Mettre à jour")}
                  </button>
                )}
                {!p.error && !job && (
                  <button class="store-btn" onClick={() => open(p.id)}>
                    {tr("Open", "Ouvrir")}
                  </button>
                )}
                {job && job.phase !== "error" ? (
                  <span class="store-btn busy indeterminate">
                    <span>{job.phase === "removing" ? tr("Removing…", "Suppression…") : tr("Installing…", "Installation…")}</span>
                  </span>
                ) : (
                  <button class={`store-btn${confirm.armed === key ? " danger" : ""}`} onClick={() => confirm.tap(key, () => run("uninstall", p.id))} aria-label={tr("Uninstall", "Désinstaller")}>
                    <TrashIcon />
                    {confirm.armed === key ? tr("Tap again", "Touche encore") : ""}
                  </button>
                )}
              </Row>
            );
          })}
          {(s.data ?? []).map((id) => {
            const item = items.find((m) => m.id === id);
            const key = `erase:${id}`;
            return (
              <Row
                key={`data:${id}`}
                icon={<ItemIcon src={item?.icon} />}
                name={item ? localText(item.name) : id}
                detail={tr("Not installed · its settings are kept", "Pas installé · ses réglages sont gardés")}
              >
                {item && (
                  <button class="store-btn" onClick={() => setSheet(id)}>
                    {tr("Reinstall", "Réinstaller")}
                  </button>
                )}
                <button class={`store-btn${confirm.armed === key ? " danger" : ""}`} onClick={() => confirm.tap(key, () => run("erase-data", id))}>
                  {confirm.armed === key ? tr("Tap again: erase", "Touche encore : effacer") : tr("Erase settings", "Effacer les réglages")}
                </button>
              </Row>
            );
          })}
          <p class="store-fine">{tr("Your Edges are in the Edges app: long press one to pin it to the dock. Order the dock: control panel (the time) → Dock", "Tes Edges sont dans l'app Edges : appui long sur l'un d'eux pour l'épingler au dock. Ranger le dock : panneau de contrôle (l'heure) → Dock")}</p>
        </div>
      )}

      {tab === "updates" && (
        <div class="store-list">
          {updateAll.length > 1 && (
            <button class="store-btn primary store-update-all" onClick={() => updateAll.forEach((m) => run("install", m.id))}>
              <DownloadIcon />
              {tr(`Update all (${updateAll.length})`, `Tout mettre à jour (${updateAll.length})`)}
            </button>
          )}
          {updates.map((m) => {
            // Nested under its parent when the parent's row is just above; always labelled with its parent.
            const nested = !!m.addonOf && updates.some((x) => x.id === m.addonOf);
            const parts = [
              m.addonOf && items.some((x) => x.id === m.addonOf) ? tr(`Add-on of ${nameOf(m.addonOf)}`, `Add-on de ${nameOf(m.addonOf)}`) : "",
              `${m.installed} → ${m.version}`,
              !m.compatible && m.reason ? m.reason : "",
            ];
            const changes = notesBetween(m.changelog, m.version, m.installed);
            return (
              <div key={m.id} class={`store-update${nested ? " addon" : ""}`}>
                <Row addon={nested} icon={<ItemIcon src={m.icon} />} name={localText(m.name)} detail={parts.filter(Boolean).join(" · ")} error={jobs.get(m.id)?.message}>
                  <PrimaryButton item={m} job={jobs.get(m.id)} quiet={updateAll.length > 1} onInstall={() => run("install", m.id)} onOpen={() => open(m.id)} />
                </Row>
                {changes.length > 0 && <ChangeNotes entries={changes} />}
              </div>
            );
          })}
          {!updates.length && (
            <p class="store-empty">
              <CheckIcon />
              {tr("Every installed Edge is up to date", "Tous les Edges installés sont à jour")}
            </p>
          )}
        </div>
      )}

      {sheetItem && (
        <Sheet
          item={sheetItem}
          job={jobs.get(sheetItem.id)}
          jobs={jobs}
          addons={items.filter((m) => m.addonOf === sheetItem.id)}
          dataKept={(s.data ?? []).includes(sheetItem.id)}
          parentName={sheetItem.addonOf ? nameOf(sheetItem.addonOf) : undefined}
          wear={sheetItem.kind === "cosmetic" ? wearOf(sheetItem.id) : undefined}
          onClose={() => setSheet(undefined)}
          run={run}
          open={(id) => {
            setSheet(undefined);
            open(id);
          }}
        />
      )}

      {whatsNewItem && (
        <WhatsNew
          item={whatsNewItem}
          from={whatsNew[0]!.from}
          onClose={closeWhatsNew}
          open={(id) => {
            closeWhatsNew();
            open(id);
          }}
        />
      )}
    </div>
  );
}
