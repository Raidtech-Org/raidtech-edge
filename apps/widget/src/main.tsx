import { render } from "preact";
import { UI_ID } from "@raidtech/protocol";
import "./styles.css";
import { hub } from "./hub.ts";
import { applySettings } from "./icue.ts";
import { connectScreenWindow } from "./screen.ts";
import { App } from "./shell/App.tsx";

applySettings();
connectScreenWindow();

// New UI bundle on the hub: reload the loader, which fetches the fresh bundle.
hub.on(UI_ID, "changed", () => location.reload());

const root = document.getElementById("app")!;
root.textContent = ""; // remove the loader's "hub offline" placeholder
render(<App />, root);
