// FlareSync's island: when a refresh brings progress (quest step, quest ready, workshop level, new raid), a short
// pill for 6 s each, wherever the user is on the Edge (RaiderFlare's own raid island always wins over it). The 6 s only
// run while this island is on screen: a pop-up nobody can see waits for it.
import { useEffect } from "preact/hooks";
import { tr, useLang } from "../../apps/widget/src/i18n.ts";
import { POPUP_MS, currentPopup, dropPopup, mapName, txt, useFlare, useLite, watchPopups } from "./store.ts";
import type { IslandSpec } from "../../apps/widget/src/modules/types.ts";
import type { FlarePopup } from "./types.ts";

/** A raid pop-up names its map in the Edge's language ("the-spaceport" → "Port spatial"); others use the hub's text. */
const popupText = (p: FlarePopup) => {
  if (p.kind !== "raid" || !p.map) return txt(p.text);
  const m = mapName(p.map, p.mapLabel);
  return tr(`New raid on ${m}`, `Nouveau raid sur ${m}`);
};

const KIND: Record<FlarePopup["kind"], () => string> = {
  "quest-step": () => tr("Quest progress", "Quête avancée"),
  "quest-ready": () => tr("Ready to hand in", "Prête à rendre"),
  station: () => tr("Workshop", "Atelier"),
  raid: () => tr("Raid synced", "Raid synchronisé"),
};

const Glyph = ({ kind }: { kind: FlarePopup["kind"] }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {kind === "raid" ? (
      <path d="M12 3.5 20 8v8l-8 4.5L4 16V8zM12 12l8-4M12 12v8.5M12 12 4 8" />
    ) : kind === "station" ? (
      <path d="M4 20h16M6 20V10l6-5 6 5v10M10 20v-5h4v5" />
    ) : kind === "quest-ready" ? (
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    ) : (
      <path d="M12 4v16M4 12h16" />
    )}
  </svg>
);

/** The pop-up inside the pill the hub draws (0.16+). Mounted only while shown whole: its 6 s run only then. */
function PopupInside({ open }: { open(): void }) {
  useLang();
  useFlare();
  const lite = useLite();
  useEffect(() => watchPopups(), []);
  const p = currentPopup();
  if (!p) return null;
  return (
    <div class={`fs-isl-in fs-isl-${p.kind}${lite ? " fs-calm" : ""}`}>
      <button class="fs-isl-main" onClick={open}>
        <span class="fs-isl-icon">
          <Glyph kind={p.kind} />
        </span>
        <span class="fs-isl-text">
          <small>{KIND[p.kind]()}</small>
          <strong>{popupText(p)}</strong>
        </span>
      </button>
    </div>
  );
}

/**
 * The pop-up next to other islands (hub 0.16.5+, `slim`): its glyph alone, in a ring that empties over the pop-up's
 * time. Watches the pop-ups too: their time runs while either view is on screen.
 */
function PopupSlim({ open }: { open(): void }) {
  useLang();
  useFlare();
  const lite = useLite();
  useEffect(() => watchPopups(), []);
  const p = currentPopup();
  if (!p) return null;
  return (
    <div class={`fs-isl-in fs-slim fs-isl-${p.kind}${lite ? " fs-calm" : ""}`}>
      <button class="fs-isl-main" onClick={open} aria-label={`${KIND[p.kind]()} · ${popupText(p)}`}>
        <span key={p.key} class="fs-slim-ring" style={{ animationDuration: `${POPUP_MS}ms` }}>
          <span class="fs-isl-icon">
            <Glyph kind={p.kind} />
          </span>
        </span>
      </button>
    </div>
  );
}

/**
 * FlareSync's island as a description (Raidtech Edge Hub 0.16+): the hub draws the pill, arbitrates it with the other
 * Edges (RaiderFlare's raid goes first) and opens RaiderFlare on the FlareSync tab. Kept in the recent list.
 */
export function useFlareIsland(): IslandSpec | null {
  useLang();
  useFlare(); // re-renders when the pop-up changes
  const p = currentPopup();
  if (!p) return null;
  return {
    key: `fs-${p.key}`,
    priority: "info",
    notify: true,
    title: popupText(p),
    subtitle: KIND[p.kind](),
    onOpen: dropPopup,
    onDismiss: dropPopup,
    Custom: PopupInside,
    slim: { Custom: PopupSlim },
  };
}

export function FlareIsland({ onOpen }: { onOpen(): void }) {
  useLang();
  useFlare(); // re-renders when the pop-up changes
  const lite = useLite();
  useEffect(() => watchPopups(), []);
  const p = currentPopup();
  if (!p) return null;
  return (
    <div class={`fs-isl fs-isl-${p.kind}${lite ? " fs-calm" : ""}`} role="status">
      <button
        class="fs-isl-main"
        onClick={() => {
          dropPopup();
          onOpen();
        }}
      >
        <span class="fs-isl-icon">
          <Glyph kind={p.kind} />
        </span>
        <span class="fs-isl-text">
          <small>{KIND[p.kind]()}</small>
          <strong>{popupText(p)}</strong>
        </span>
      </button>
    </div>
  );
}
