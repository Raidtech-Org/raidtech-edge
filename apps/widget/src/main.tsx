import { render } from "preact";
import { UI_ID } from "@raidtech/protocol";
import "./styles.css";
import "./lite.css";
import { hub } from "./hub.ts";
import { applySettings } from "./icue.ts";
import { syncIslandSettings } from "./islands/store.ts";
import { syncDockLayout, syncLite } from "./modules/registry.ts";
import { startPackages } from "./packages.ts";
import { connectScreenWindow } from "./screen.ts";
import { installSdk } from "./sdk.ts";
import { App } from "./shell/App.tsx";

applySettings();
// Installed modules: their view.js finds the interface's libraries on window.RaidtechEdge.
installSdk();
syncDockLayout();
syncLite();
syncIslandSettings();
startPackages();
connectScreenWindow();

// New UI bundle on the hub: reload the loader, which fetches the fresh bundle.
hub.on(UI_ID, "changed", () => location.reload());

const root = document.getElementById("app")!;
root.textContent = ""; // remove the loader's "hub offline" placeholder
render(<App />, root);
