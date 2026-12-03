import { useEffect, useState } from "preact/hooks";
import { LANGS, UI_ID, UPDATE_ID, type HubUpdateState, type Lang } from "@raidtech/protocol";
import { useHubStatus, useNow } from "../hooks.ts";
import { hub, type HubStatus as Status } from "../hub.ts";
import { locale, tr, useLang } from "../i18n.ts";
import { CloseIcon } from "../icons.tsx";
import { useNav } from "./nav.ts";

const statusText = (s: Status) =>
  s === "online" ? tr("Connected", "Connecté") : s === "connecting" ? tr("Connecting…", "Connexion…") : tr("Not connected", "Non connecté");

const LANG_NAMES: Record<Lang, string> = { en: "English", fr: "Français" };

/** Update state of Raidtech Edge Hub (undefined while offline or if the hub has no update module). */
function useUpdateState() {
  const status = useHubStatus();
  const [state, setState] = useState<HubUpdateState>();
  const supported = status === "online" && hub.hasModule(UPDATE_ID);
  useEffect(() => {
    if (!supported) return setState(undefined);
    hub.request<HubUpdateState>(UPDATE_ID, "state").then(setState, () => {});
    return hub.on<HubUpdateState>(UPDATE_ID, "state", setState);
  }, [supported]);
  return state;
}

/** Bottom of the dock: the time, next to the Raidtech Edge Hub status button (opens the hub panel). */
export function DockFooter() {
  const status = useHubStatus();
  const now = useNow(1000);
  const update = useUpdateState();
  const { toast } = useNav();
  const [open, setOpen] = useState(false);

  // Reloaded after an update (see hub.ts): say so once the new hub is here.
  useEffect(() => {
    if (status !== "online") return;
    let from: string | null = null;
    try {
      from = sessionStorage.getItem("raidtech:updated-from");
      sessionStorage.removeItem("raidtech:updated-from");
    } catch {
      /* ignore */
    }
    if (from) toast(tr(`Raidtech Edge Hub updated: ${from} → ${hub.hubVersion}`, `Raidtech Edge Hub mis à jour : ${from} → ${hub.hubVersion}`));
  }, [status]);

  const badge = update?.available || update?.phase === "downloading" || update?.phase === "installing";

  return (
    <>
      <button class={`dock-foot${open ? " open" : ""}`} onClick={() => setOpen((o) => !o)} aria-label={`Raidtech Edge Hub: ${statusText(status)}`}>
        <span class="dock-time">{/* 24 h: "02:21 AM" does not fit the narrow dock. */}
          {now.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}</span>
        <span class={`hub-dot ${status}`}>{badge && <span class="hub-dot-badge" />}</span>
      </button>
      {open && <HubPanel status={status} update={update} onClose={() => setOpen(false)} />}
    </>
  );
}

function HubPanel({ status, update, onClose }: { status: Status; update?: HubUpdateState; onClose(): void }) {
  const { toast } = useNav();
  const lang = useLang();
  const act = (action: "check" | "install") =>
    hub.request(UPDATE_ID, action, undefined, action === "check" ? 20_000 : 5000).catch((e: Error) => toast(e.message, "error"));
  const pickLang = (l: Lang) => l !== lang && hub.request(UI_ID, "set-lang", { lang: l }).catch((e: Error) => toast(e.message, "error"));

  const busy = update && (update.phase === "checking" || update.phase === "downloading" || update.phase === "installing");
  const pct = Math.round((update?.progress ?? 0) * 100);

  let line: string;
  if (status !== "online") line = tr("Start Raidtech Edge Hub on your PC.", "Lance Raidtech Edge Hub sur ton PC.");
  else if (!update) line = tr("This hub cannot be updated from the Edge yet.", "Ce hub ne gère pas encore les mises à jour depuis l'Edge.");
  else if (update.phase === "checking") line = tr("Checking for updates…", "Recherche d'une mise à jour…");
  else if (update.phase === "downloading") line = tr(`Downloading version ${update.latest}… ${pct} %`, `Téléchargement de la version ${update.latest}… ${pct} %`);
  else if (update.phase === "installing")
    line = tr("Installing… the hub restarts, the screen will reload.", "Installation… le hub redémarre, l'écran va se recharger.");
  else if (update.phase === "error") line = update.message ?? tr("Error", "Erreur");
  else if (update.available) line = tr(`Version ${update.latest} is available.`, `Version ${update.latest} disponible.`);
  else if (update.checkedAt)
    line = update.latest
      ? tr("Raidtech Edge Hub is up to date.", "Raidtech Edge Hub est à jour.")
      : tr("No version published yet.", "Aucune version publiée pour l'instant.");
  else line = tr("Not checked yet.", "Pas encore vérifié.");

  return (
    <div class="hub-panel-backdrop" onClick={onClose}>
      <div class="hub-panel" onClick={(e) => e.stopPropagation()}>
        <div class="hub-panel-head">
          <span class={`hub-dot ${status}`} />
          <div>
            <strong>Raidtech Edge Hub</strong>
            <small>
              {statusText(status)}
              {status === "online" && hub.hubVersion && ` · v${hub.hubVersion}`}
            </small>
          </div>
          <button class="hub-panel-close" onClick={onClose} aria-label={tr("Close", "Fermer")}>
            <CloseIcon />
          </button>
        </div>

        <p class={`hub-panel-line${update?.phase === "error" ? " error" : ""}`}>{line}</p>
        {update?.phase === "downloading" && (
          <div class="hub-progress">
            <span style={{ width: `${pct}%` }} />
          </div>
        )}

        {update && status === "online" && (
          <div class="hub-panel-actions">
            {update.available && update.canInstall && (
              <button class="hub-panel-btn primary" disabled={!!busy} onClick={() => act("install")}>
                {tr(`Update to ${update.latest}`, `Mettre à jour vers ${update.latest}`)}
              </button>
            )}
            <button class="hub-panel-btn" disabled={!!busy} onClick={() => act("check")}>
              {tr("Check for updates", "Rechercher une mise à jour")}
            </button>
            {update.available && !update.canInstall && update.reason && <p class="hub-panel-note">{update.reason}</p>}
          </div>
        )}

        {status === "online" && (
          <div class="hub-panel-lang">
            <span>{tr("Language", "Langue")}</span>
            <div class="hub-seg" role="radiogroup" aria-label={tr("Language", "Langue")}>
              {LANGS.map((l) => (
                <button key={l} role="radio" aria-checked={lang === l} class={lang === l ? "on" : ""} onClick={() => pickLang(l)}>
                  {LANG_NAMES[l]}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
