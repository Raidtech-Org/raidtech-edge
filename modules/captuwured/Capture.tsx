import { useEffect, useRef, useState } from "preact/hooks";
import { locale, tr } from "../../apps/widget/src/i18n.ts";
import { CloseIcon } from "../../apps/widget/src/icons.tsx";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { ClipIcon, ShotIcon } from "./icons.tsx";
import { openOnPc, pictureUrl } from "./store.ts";
import type { Capture } from "./types.ts";
import { length, when } from "./viewlogic.ts";

const kind = (c: Capture) => (c.kind === "clip" ? tr("Clip", "Clip") : tr("Screenshot", "Capture"));
const taken = (c: Capture) => when(c.taken_at, new Date(), locale(), tr);

/** Its picture, or its icon while there is none. */
function Picture({ capture, size }: { capture: Capture; size: "thumb" | "large" }) {
  const url = pictureUrl(size, capture.media);
  const [failed, setFailed] = useState<string>();
  if (failed === url) return <span class="cu-nopic">{capture.kind === "clip" ? <ClipIcon /> : <ShotIcon />}</span>;
  return <img src={url} alt="" draggable={false} decoding="async" onError={() => setFailed(url)} />;
}

export function CaptureTile({ capture, onOpen }: { capture: Capture; onOpen(): void }) {
  return (
    <button class="cu-tile" onClick={onOpen} aria-label={`${kind(capture)}, ${capture.game}, ${taken(capture)}`}>
      <Picture capture={capture} size="thumb" />
      <span class="cu-tile-foot">
        <span class="cu-tile-when">{taken(capture)}</span>
        <span class="cu-tile-kind">
          {capture.kind === "clip" ? <ClipIcon /> : <ShotIcon />}
          {length(capture.duration_ms)}
        </span>
      </span>
    </button>
  );
}

/** A capture over the view. Opening it on the PC is a second step: a stray tap must not cover the game. */
export function CaptureSheet({ capture, onClose }: { capture: Capture; onClose(): void }) {
  const { toast } = useNav();
  const [busy, setBusy] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const open = () => {
    setBusy(true);
    openOnPc(capture.media).then(
      () => {
        toast(tr("Opened on the PC", "Ouvert sur le PC"));
        onClose();
      },
      (err: Error) => {
        toast(err.message, "error");
        setBusy(false);
      },
    );
  };
  return (
    <div class="cu-sheet" role="dialog" aria-modal="true" aria-label={`${kind(capture)}, ${capture.game}`}>
      <div class="cu-sheet-pic">
        <Picture capture={capture} size="large" />
      </div>
      <div class="cu-sheet-side">
        <div>
          <h2>{capture.game}</h2>
          <p>
            {kind(capture)}
            {capture.duration_ms !== null ? ` · ${length(capture.duration_ms)}` : ""} · {taken(capture)}
          </p>
        </div>
        <button class="cu-btn cu-main" disabled={busy} onClick={open}>
          {tr("Open on the PC", "Ouvrir sur le PC")}
        </button>
        <button class="cu-btn" ref={close} onClick={onClose}>
          <CloseIcon />
          {tr("Close", "Fermer")}
        </button>
      </div>
    </div>
  );
}
