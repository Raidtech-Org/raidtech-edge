import { useEffect, useState } from "preact/hooks";
import { STORE_ID, type CatalogItem, type PackageInfo, type StoreJob, type StoreState } from "@raidtech/protocol";
import { HUB_HTTP, hub } from "../../hub.ts";
import { locale, tr } from "../../i18n.ts";
import { CheckIcon, CloseIcon, DownloadIcon, GridIcon, ReloadIcon, TrashIcon, VerifiedIcon } from "../../icons.tsx";
import { localText, useStoreState } from "../../packages.ts";
import { storeUpdates, updatableNow } from "../../storeUpdates.ts";
import { useNav } from "../../shell/nav.ts";
import { requestAddonTab } from "../../addons.ts";
import { useModules } from "../registry.ts";
import type { WidgetModule } from "../types.ts";
import "./store.css";

type Tab = "discover" | "installed" | "updates";
type Action = "check" | "install" | "uninstall" | "erase-data";

/** The catalogue is read again when the Store opens if the last read is older than this. */
const STALE_MS = 10 * 60 * 1000;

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

/** The main button of a catalogue module: install, update, open, or the progress of what is running. */
function PrimaryButton({ item, job, onInstall, onOpen }: { item: CatalogItem; job?: StoreJob; onInstall(): void; onOpen(): void }) {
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
      <button class="store-btn primary" onClick={(e) => (e.stopPropagation(), onInstall())}>
        <DownloadIcon />
        {tr("Update", "Mettre à jour")}
      </button>
    );
  if (item.installed)
    return (
      <button class="store-btn" onClick={(e) => (e.stopPropagation(), onOpen())}>
        {tr("Open", "Ouvrir")}
      </button>
    );
  return (
    <button class="store-btn primary" onClick={(e) => (e.stopPropagation(), onInstall())}>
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
        <PrimaryButton item={item} job={job} onInstall={() => run("install", item.id)} onOpen={() => open(item.id)} />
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
  onClose,
  run,
  open,
}: {
  item: CatalogItem;
  job?: StoreJob;
  jobs: Map<string, StoreJob>;
  addons: CatalogItem[];
  dataKept: boolean;
  onClose(): void;
  run(a: Action, id: string): void;
  open(id: string): void;
}) {
  const confirm = useConfirm();
  const busy = !!job && job.phase !== "error";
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
              {item.author && <span>{tr(`by ${item.author}`, `par ${item.author}`)}</span>}
              <span>v{item.version}</span>
              <span>{sizeText(item.size)}</span>
            </div>
          </div>
        </div>
        {item.description && <p class="store-desc">{localText(item.description)}</p>}
        {item.installed && (
          <p class="store-note">
            {item.update
              ? tr(`Version ${item.installed} installed. Your settings are kept by the update.`, `Version ${item.installed} installée. Tes réglages sont gardés par la mise à jour.`)
              : tr(`Installed (version ${item.installed}).`, `Installé (version ${item.installed}).`)}
          </p>
        )}
        {!item.installed && dataKept && (
          <p class="store-note">{tr("Your settings from the last install are still on the PC: they come back if you install it.", "Tes réglages de la dernière installation sont encore sur le PC : tu les retrouves en l'installant.")}</p>
        )}
        {!item.compatible && item.reason && <p class="store-note warn">{item.reason}</p>}
        {job?.phase === "error" && <p class="store-note error">{job.message}</p>}
        <div class="store-sheet-actions">
          <PrimaryButton item={item} job={job} onInstall={() => run("install", item.id)} onOpen={() => open(item.id)} />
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
        {item.installed && !busy && <p class="store-fine">{tr("Uninstalling keeps its settings on the PC.", "Désinstaller garde ses réglages sur le PC.")}</p>}
        {addons.length > 0 && (
          <div class="store-addons">
            <h3>{tr("Add-ons", "Modules complémentaires")}</h3>
            {addons.map((a) => (
              <AddonRow key={a.id} item={a} job={jobs.get(a.id)} run={run} open={open} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Card({ item, job, onOpen, run, open }: { item: CatalogItem; job?: StoreJob; onOpen(): void; run(a: Action, id: string): void; open(id: string): void }) {
  return (
    <div class="store-card" role="button" tabIndex={0} onClick={onOpen}>
      <div class="store-card-top">
        <ItemIcon src={item.icon} />
        <div class="store-card-title">
          <strong>{localText(item.name)}</strong>
          <Badge item={item} />
        </div>
      </div>
      <p>{localText(item.description)}</p>
      <div class="store-card-bottom">
        {job?.phase === "error" ? <span class="store-card-error">{tr("Failed: tap for details", "Échec : touche pour le détail")}</span> : <span />}
        <PrimaryButton item={item} job={job} onInstall={() => run("install", item.id)} onOpen={() => open(item.id)} />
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
  const confirm = useConfirm();

  const catalog = s.catalog;
  const items = catalog?.modules ?? [];
  // Add-ons are shown on their parent's card (and under it in Installed), not on their own.
  const topItems = items.filter((m) => !m.addonOf);
  const jobs = new Map((s.jobs ?? []).map((j) => [j.id, j]));
  // Add-on updates are listed too, each right after its parent: the Store's red dot counts the same list.
  const updates = storeUpdates(items);
  const updateAll = updatableNow(updates, (id) => jobs.has(id));
  const nameOf = (id: string) => {
    const m = items.find((x) => x.id === id);
    return m ? localText(m.name) : id;
  };
  const packages = s.packages;
  const addonsOf = (id: string) => packages.filter((p) => p.addonOf === id);
  // An add-on whose parent is not installed (should not happen: it leaves with it) stays visible at the top level.
  const topPackages = packages.filter((p) => !p.addonOf || !packages.some((x) => x.id === p.addonOf));
  const builtins = ordered.filter((m) => m.source === "builtin");
  const run = (a: Action, id: string) => void act(a, id, toast);
  /** Opens a module; an add-on opens its parent on the add-on's tab. */
  const open = (id: string) => {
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
      `Updated at ${new Date(catalog.checkedAt).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}`,
      `Mis à jour à ${new Date(catalog.checkedAt).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}`,
    );
  else status = tr("Not read yet", "Pas encore lu");

  const sheetItem = sheet ? items.find((m) => m.id === sheet) : undefined;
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
                  : tr("No Edge in the Store yet.", "Aucun Edge dans le Store pour l'instant.")}
            </p>
          )}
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
                detail={`v${p.version} · ${p.source === "store" ? tr("from the store", "depuis le store") : tr("local folder", "dossier local")}`}
                error={job?.phase === "error" ? job.message : p.error}
              >
                {item?.update && !job && (
                  <button class="store-btn primary" onClick={() => run("install", p.id)}>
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
          <p class="store-fine">{tr("Your Edges are in the Edges app: long press one to pin it to the dock. Order the dock: control panel (the time) → Dock.", "Tes Edges sont dans l'app Edges : appui long sur l'un d'eux pour l'épingler au dock. Ranger le dock : panneau de contrôle (l'heure) → Dock.")}</p>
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
              m.addonOf && items.some((x) => x.id === m.addonOf) ? tr(`Add-on of ${nameOf(m.addonOf)}`, `Module complémentaire de ${nameOf(m.addonOf)}`) : "",
              `${m.installed} → ${m.version}`,
              !m.compatible && m.reason ? m.reason : "",
            ];
            return (
              <Row key={m.id} addon={nested} icon={<ItemIcon src={m.icon} />} name={localText(m.name)} detail={parts.filter(Boolean).join(" · ")} error={jobs.get(m.id)?.message}>
                <PrimaryButton item={m} job={jobs.get(m.id)} onInstall={() => run("install", m.id)} onOpen={() => open(m.id)} />
              </Row>
            );
          })}
          {!updates.length && (
            <p class="store-empty">
              <CheckIcon />
              {tr("Every installed Edge is up to date.", "Tous les Edges installés sont à jour.")}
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
          onClose={() => setSheet(undefined)}
          run={run}
          open={(id) => {
            setSheet(undefined);
            open(id);
          }}
        />
      )}
    </div>
  );
}
