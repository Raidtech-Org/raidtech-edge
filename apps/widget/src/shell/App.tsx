import { useCallback, useEffect, useMemo, useState } from "preact/hooks";
import { loadPref, savePref, useHubStatus } from "../hooks.ts";
import { useAllAddons } from "../addons.ts";
import { hub } from "../hub.ts";
import { IslandHost, IslandProbes } from "../islands/Host.tsx";
import { tr, useLang } from "../i18n.ts";
import { PlugIcon } from "../icons.tsx";
import { EdgeAlertProbe } from "../modules/edges/EdgesView.tsx";
import { EDGES_ID, isEdge, useModules } from "../modules/registry.ts";
import { Dock } from "./Dock.tsx";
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
  // An app that is not in the dock: an Edge (or the Store) lights the Edges button, the others the Home one.
  const dockActive = modules.some((m) => m.id === active.id) ? active.id : isEdge(active) || active.id === "store" ? EDGES_ID : "home";
  const available = !active.hubModule || (status === "online" && hub.hasModule(active.hubModule));
  // The Edges whose island can show: the hub is there, and so is their hub side.
  const live = status === "online" ? openable.filter((m) => !m.hubModule || hub.hasModule(m.hubModule)) : [];
  const addons = useAllAddons();

  useEffect(() => hub.connect(), []);

  return (
    <NavContext.Provider value={nav}>
      <div class="shell">
        <Dock activeId={dockActive} />
        <main class="stage" key={`${active.id}:${lang}`}>
          {available ? <active.View /> : <HubMissing name={active.name} />}
        </main>
        <IslandProbes modules={live} addons={addons} go={go} />
        <IslandHost active={active.id} legacy={live} addons={addons} go={go} />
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
