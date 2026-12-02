import { useCallback, useEffect, useMemo, useState } from "preact/hooks";
import { loadPref, savePref, useCompact, useHubStatus } from "../hooks.ts";
import { hub } from "../hub.ts";
import { PlugIcon } from "../icons.tsx";
import { modules } from "../modules/registry.ts";
import { AlertDot } from "./AlertDot.tsx";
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
      <strong>{status === "online" ? `Module « ${name} » indisponible` : "Raidtech Edge Hub non connecté"}</strong>
      <p>
        {status === "online"
          ? "Mets à jour Raidtech Edge Hub sur ton PC pour activer ce module."
          : "Lance Raidtech Edge Hub sur ton PC. La connexion se fera toute seule."}
      </p>
    </div>
  );
}

export function App() {
  const status = useHubStatus();
  const [compact] = useCompact();
  const [current, setCurrent] = useState(() => {
    const saved = loadPref("module", "home");
    return modules.some((m) => m.id === saved) ? saved : "home";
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
  const active = modules.find((m) => m.id === current) ?? modules[0]!;
  const available = !active.hubModule || (status === "online" && hub.hasModule(active.hubModule));

  useEffect(() => hub.connect(), []);

  return (
    <NavContext.Provider value={nav}>
      <div class={`shell${compact ? " compact" : ""}`}>
        <nav class="dock">
          {modules.map((m) => (
            <button key={m.id} class={`dock-btn${m.id === current ? " active" : ""}`} onClick={() => go(m.id)} aria-label={m.name}>
              <span class="dock-icon">
                <m.icon />
                {m.useAlert && <AlertDot use={m.useAlert} />}
              </span>
              <span class="dock-label">{m.name}</span>
            </button>
          ))}
          <span class={`hub-dot ${status}`} title={`Hub : ${status}`} />
        </nav>
        <main class="stage" key={active.id}>
          {available ? <active.View /> : <HubMissing name={active.name} />}
        </main>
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
