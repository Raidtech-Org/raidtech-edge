import { useCallback, useEffect, useMemo, useState } from "preact/hooks";
import { loadPref, savePref, useHubStatus } from "../hooks.ts";
import { hub } from "../hub.ts";
import { tr, useLang } from "../i18n.ts";
import { PlugIcon } from "../icons.tsx";
import { EdgeAlertProbe } from "../modules/edges/EdgesView.tsx";
import { EDGES_ID, useModules } from "../modules/registry.ts";
import { AlertDot } from "./AlertDot.tsx";
import { DockFooter } from "./HubStatus.tsx";
import { NavContext, type Nav } from "./nav.ts";

interface Toast {
  id: number;
  text: string;
  kind: "info" | "error";
}

function HubMissing({ name }: { name: string }) {
  const status = useHubStatus();
  return (
    <div class="hub-missing">
      <span class="hub-missing-icon">
        <PlugIcon />
      </span>
      <strong>
        {status === "online"
          ? tr(`“${name}” unavailable`, `« ${name} » indisponible`)
          : tr("Raidtech Edge Hub not connected", "Raidtech Edge Hub non connecté")}
      </strong>
      <p>
        {status === "online"
          ? tr(`Update Raidtech Edge Hub on your PC to enable ${name}.`, `Mets à jour Raidtech Edge Hub sur ton PC pour activer ${name}.`)
          : tr("Start Raidtech Edge Hub on your PC. It connects by itself.", "Lance Raidtech Edge Hub sur ton PC. La connexion se fera toute seule.")}
      </p>
    </div>
  );
}

export function App() {
  const status = useHubStatus();
  const lang = useLang();
  const { visible: modules, openable, edges, pinned } = useModules();
  // The saved module may be an installed one whose script is still loading: kept, home shows meanwhile.
  const [current, setCurrent] = useState(() => {
    const saved = loadPref<string>("module", "home");
    return saved === "music" ? "media" : saved; // renamed in 0.6
  });
  const [toasts, setToasts] = useState<Toast[]>([]);

  const toast = useCallback((text: string, kind: "info" | "error" = "info") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);

  const go = useCallback((id: string) => {
    setCurrent(id);
    savePref("module", id);
  }, []);

  const nav = useMemo<Nav>(() => ({ current, go, toast }), [current, go, toast]);
  const active = openable.find((m) => m.id === current) ?? modules.find((m) => m.id === "home") ?? modules[0]!;
  // An Edge opened from the Edges app (not in the dock): the Edges button stays lit, a tap goes back to the grid.
  const dockActive = modules.some((m) => m.id === active.id) ? active.id : EDGES_ID;
  const available = !active.hubModule || (status === "online" && hub.hasModule(active.hubModule));

  useEffect(() => hub.connect(), []);

  return (
    <NavContext.Provider value={nav}>
      <div class="shell">
        <nav class="dock">
          {modules.map((m) => (
            <button key={m.id} class={`dock-btn${m.id === dockActive ? " active" : ""}`} onClick={() => go(m.id)} aria-label={m.name}>
              <span class="dock-icon">
                <m.icon />
                {m.useAlert && <AlertDot use={m.useAlert} />}
              </span>
              <span class="dock-label">{m.name}</span>
            </button>
          ))}
          <DockFooter />
        </nav>
        <main class="stage" key={`${active.id}:${lang}`}>
          {available ? <active.View /> : <HubMissing name={active.name} />}
        </main>
        <div class="islands">
          {openable.map((m) =>
            m.Island && m.id !== active.id && status === "online" && (!m.hubModule || hub.hasModule(m.hubModule)) ? (
              <m.Island key={m.id} onOpen={() => go(m.id)} />
            ) : null,
          )}
        </div>
        {edges.map((m) =>
          m.useAlert && !pinned.includes(m.id) && status === "online" && (!m.hubModule || hub.hasModule(m.hubModule)) ? (
            <EdgeAlertProbe key={m.id} id={m.id} use={m.useAlert} />
          ) : null,
        )}
        <div class="toasts">
          {toasts.map((t) => (
            <div key={t.id} class={`toast ${t.kind}`}>
              {t.text}
            </div>
          ))}
        </div>
      </div>
    </NavContext.Provider>
  );
}
