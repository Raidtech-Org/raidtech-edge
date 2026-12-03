import { useEffect, useState } from "preact/hooks";
import { UPDATE_ID, type HubUpdateState } from "@raidtech/protocol";
import { useHubStatus, useNow } from "../hooks.ts";
import { hub, type HubStatus as Status } from "../hub.ts";
import { CloseIcon } from "../icons.tsx";
import { useNav } from "./nav.ts";

const STATUS_TEXT: Record<Status, string> = {
  online: "Connecté",
  connecting: "Connexion…",
  offline: "Non connecté",
};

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
    if (from) toast(`Raidtech Edge Hub mis à jour : ${from} → ${hub.hubVersion}`);
  }, [status]);

  const badge = update?.available || update?.phase === "downloading" || update?.phase === "installing";

  return (
    <>
      <button
        class={`dock-foot${open ? " open" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-label={`Raidtech Edge Hub : ${STATUS_TEXT[status]}`}
      >
        <span class="dock-time">{now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
        <span class={`hub-dot ${status}`}>{badge && <span class="hub-dot-badge" />}</span>
      </button>
      {open && <HubPanel status={status} update={update} onClose={() => setOpen(false)} />}
    </>
  );
}

function HubPanel({ status, update, onClose }: { status: Status; update?: HubUpdateState; onClose(): void }) {
  const { toast } = useNav();
  const act = (action: "check" | "install") =>
    hub.request(UPDATE_ID, action, undefined, action === "check" ? 20_000 : 5000).catch((e: Error) => toast(e.message, "error"));

  const busy = update && (update.phase === "checking" || update.phase === "downloading" || update.phase === "installing");

  let line: string;
  if (status !== "online") line = "Lance Raidtech Edge Hub sur ton PC.";
  else if (!update) line = "Ce hub ne gère pas encore les mises à jour depuis l'Edge.";
  else if (update.phase === "checking") line = "Recherche d'une mise à jour…";
  else if (update.phase === "downloading") line = `Téléchargement de la version ${update.latest}… ${Math.round((update.progress ?? 0) * 100)} %`;
  else if (update.phase === "installing") line = "Installation… le hub redémarre, l'écran va se recharger.";
  else if (update.phase === "error") line = update.message ?? "Erreur";
  else if (update.available) line = `Version ${update.latest} disponible.`;
  else if (update.checkedAt) line = update.latest ? "Raidtech Edge Hub est à jour." : "Aucune version publiée pour l'instant.";
  else line = "Pas encore vérifié.";

  return (
    <div class="hub-panel-backdrop" onClick={onClose}>
      <div class="hub-panel" onClick={(e) => e.stopPropagation()}>
        <div class="hub-panel-head">
          <span class={`hub-dot ${status}`} />
          <div>
            <strong>Raidtech Edge Hub</strong>
            <small>
              {STATUS_TEXT[status]}
              {status === "online" && hub.hubVersion && ` · v${hub.hubVersion}`}
            </small>
          </div>
          <button class="hub-panel-close" onClick={onClose} aria-label="Fermer">
            <CloseIcon />
          </button>
        </div>

        <p class={`hub-panel-line${update?.phase === "error" ? " error" : ""}`}>{line}</p>
        {update?.phase === "downloading" && (
          <div class="hub-progress">
            <span style={{ width: `${Math.round((update.progress ?? 0) * 100)}%` }} />
          </div>
        )}

        {update && status === "online" && (
          <div class="hub-panel-actions">
            {update.available && update.canInstall && (
              <button class="hub-panel-btn primary" disabled={!!busy} onClick={() => act("install")}>
                Mettre à jour vers {update.latest}
              </button>
            )}
            <button class="hub-panel-btn" disabled={!!busy} onClick={() => act("check")}>
              Rechercher une mise à jour
            </button>
            {update.available && !update.canInstall && update.reason && <p class="hub-panel-note">{update.reason}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
