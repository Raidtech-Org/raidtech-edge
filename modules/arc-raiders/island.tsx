import { HUB_HTTP } from "../../apps/widget/src/hub.ts";
import { tr } from "../../apps/widget/src/i18n.ts";
import { CloseIcon } from "../../apps/widget/src/icons.tsx";
import { countdown, dismiss, useReminder } from "./store.ts";

/** While another Edge is on screen: a favorite condition starts in a few minutes (or just started). */
export function ArcIsland({ onOpen }: { onOpen(): void }) {
  const { reminder: e, now } = useReminder();
  if (!e) return null;
  const left = e.start - now;
  return (
    <div class={`arc-isl${left <= 0 ? " started" : ""}`} role="status">
      <button class="arc-isl-main" onClick={onOpen}>
        <span class="arc-isl-icon">{e.icon ? <img src={HUB_HTTP + e.icon} alt="" draggable={false} /> : null}</span>
        <span class="arc-isl-text">
          <strong>{e.label}</strong>
          <small>
            {e.map} · {left > 0 ? tr(`starts in ${countdown(left)}`, `commence dans ${countdown(left)}`) : tr("starting now", "commence maintenant")}
          </small>
        </span>
      </button>
      <button class="arc-isl-close" onClick={() => dismiss(e)} aria-label={tr("Close", "Fermer")}>
        <CloseIcon />
      </button>
    </div>
  );
}
