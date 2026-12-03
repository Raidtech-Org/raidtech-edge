import { useEffect, useState } from "preact/hooks";
import { LAUNCHER_ID, type LauncherItem } from "@raidtech/protocol";
import { useHubStatus } from "../../hooks.ts";
import { HUB_HTTP, hub } from "../../hub.ts";
import { tr } from "../../i18n.ts";
import { useNav } from "../../shell/nav.ts";

export function LauncherView() {
  const status = useHubStatus();
  const { toast } = useNav();
  const [items, setItems] = useState<LauncherItem[] | null>(null);
  const [launching, setLaunching] = useState<string | null>(null);

  useEffect(() => {
    if (status !== "online") return;
    hub.request<LauncherItem[]>(LAUNCHER_ID, "list").then(setItems, (e: Error) => toast(e.message, "error"));
    return hub.on<LauncherItem[]>(LAUNCHER_ID, "changed", setItems);
  }, [status]);

  const launch = (item: LauncherItem) => {
    setLaunching(item.id);
    setTimeout(() => setLaunching((cur) => (cur === item.id ? null : cur)), 900);
    hub.request(LAUNCHER_ID, "launch", { id: item.id }).catch((e: Error) => toast(e.message, "error"));
  };

  if (!items) return <div class="empty">{tr("Loading…", "Chargement…")}</div>;
  if (items.length === 0) {
    return (
      <div class="empty">
        {tr("No apps. Add them in ", "Aucune application. Ajoute-les dans ")}
        <code>launcher.json</code>
        {tr(" (hub folder).", " (dossier du hub).")}
      </div>
    );
  }

  return (
    <div class="launcher-grid">
      {items.map((item) => (
        <button
          key={item.id}
          class={`tile${launching === item.id ? " launching" : ""}`}
          style={item.color ? { "--tile": item.color } : undefined}
          onClick={() => launch(item)}
        >
          <span class="tile-icon">
            {item.icon ? <img src={HUB_HTTP + item.icon} alt="" draggable={false} /> : <span class="tile-letter">{item.label.slice(0, 1)}</span>}
          </span>
          <span class="tile-label">{item.label}</span>
        </button>
      ))}
    </div>
  );
}
