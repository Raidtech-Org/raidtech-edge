// FlareSync's island: when a refresh brings progress (quest step, quest ready, workshop level, new raid), a short
// pill for 6 s each, wherever the user is on the Edge (RaiderFlare's own raid island always wins over it).
import { tr, useLang } from "../../apps/widget/src/i18n.ts";
import { currentPopup, dropPopup, txt, useFlare, useLite } from "./store.ts";
import type { FlarePopup } from "./types.ts";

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

export function FlareIsland({ onOpen }: { onOpen(): void }) {
  useLang();
  useFlare(); // re-renders when the pop-up changes
  const lite = useLite();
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
          <strong>{txt(p.text)}</strong>
        </span>
      </button>
    </div>
  );
}
