import { render } from "preact";
import "./styles.css";
import { applySettings } from "./icue.ts";
import { App } from "./shell/App.tsx";

applySettings();
render(<App />, document.getElementById("app")!);
