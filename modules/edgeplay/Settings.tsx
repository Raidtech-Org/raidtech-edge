// Settings (the gear): the view, one illustrated card per view in two groups (a tap saves it, the page stays), and
// the Display switches (Animations, Console keys). Lying, the cards run in rows with Display beside them, so the
// page fits the screen; standing, everything in one column.
import { tr } from "../../apps/widget/src/i18n.ts";
import { BackIcon, CheckIcon, PulseIcon } from "../../apps/widget/src/icons.tsx";
import { Switch } from "./GameSheet.tsx";
import { ViewArt } from "./illustrations.tsx";
import { useAct, useEdgePlay, useLite } from "./store.ts";
import { VIEW_IDS, type ViewId } from "./types.ts";
import { shownView, VIEWS } from "./views/index.ts";

/** A console key (the Console keys switch): a rounded key with a lip. */
const KeyIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="4" y="5" width="16" height="11" rx="3" />
    <path d="M5 16.5v1a2.5 2.5 0 0 0 2.5 2.5h9a2.5 2.5 0 0 0 2.5-2.5v-1" />
  </svg>
);

// Special sits under Classic. Unfinished views (`incomplete`) are not offered.
const GROUPS = [
  { id: "classic", label: () => tr("Classic", "Classiques") },
  { id: "special", label: () => tr("Special", "Spéciales") },
] as const;

function Card({ id, on, onPick }: { id: ViewId; on: boolean; onPick(): void }) {
  const v = VIEWS[id];
  return (
    <button class={`ep-card ep-press${on ? " on" : ""}`} aria-pressed={on} onClick={onPick}>
      <span class="ep-card-art">
        <ViewArt id={id} />
        {on && (
          <span class="ep-card-check">
            <CheckIcon />
          </span>
        )}
      </span>
      <strong>{v.name()}</strong>
      <small>{v.line()}</small>
    </button>
  );
}

export function Settings({ calm, onBack }: { calm: string; onBack(): void }) {
  const s = useEdgePlay();
  const act = useAct();
  const lite = useLite();
  // What the library really shows (an unfinished view saved earlier shows Featured, so Featured is the one ticked).
  const view = s ? shownView(s.view) : undefined;
  const animations = s?.animations ?? true;
  const consoleKeys = s?.consoleKeys ?? false;

  return (
    <div class={`ep ep-settings${calm}`}>
      <div class="ep-top">
        <button class="ep-back" onClick={onBack} aria-label={tr("Back", "Retour")}>
          <BackIcon />
        </button>
        <h1 class="ep-title">{tr("Settings", "Réglages")}</h1>
      </div>

      <div class="ep-set-body">
        <section class="ep-set-sec">
          <h2>{tr("View", "Vue")}</h2>
          <div class="ep-set-groups">
            {GROUPS.map((g) => (
              <div key={g.id} class="ep-set-group">
                <h3>{g.label()}</h3>
                <div class="ep-cards">
                  {VIEW_IDS.filter((id) => VIEWS[id].group === g.id && !VIEWS[id].incomplete).map((id) => (
                    <Card key={id} id={id} on={id === view} onPick={() => s && id !== view && void act("options", { view: id })} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section class="ep-set-sec ep-set-display">
          <h2>{tr("Display", "Affichage")}</h2>
          <div class="ep-set-row">
            <Switch
              kind="anim"
              on={animations}
              label={tr("Animations", "Animations")}
              icon={<PulseIcon />}
              onPress={() => s && void act("options", { animations: !animations })}
            />
            <Switch
              kind="keys"
              on={consoleKeys}
              label={tr("Console keys", "Touches de console")}
              icon={<KeyIcon />}
              onPress={() => s && void act("options", { consoleKeys: !consoleKeys })}
            />
            {lite && <p class="ep-set-note">{tr("Lite mode already turns motion off", "Le mode Lite coupe déjà les animations")}</p>}
          </div>
        </section>
      </div>
    </div>
  );
}
