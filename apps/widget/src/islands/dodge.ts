import type { RefObject } from "preact";
import { useEffect } from "preact/hooks";
import type { IslandSettings } from "@raidtech/protocol";

/** Room kept around the islands, in screen pixels. */
const MARGIN = 12;
/** At most one layout pass this often: views change a lot (speakers, timers) and the Xeneon is slow. */
const THROTTLE_MS = 250;
/** Things the finger or the eye needs whole: the islands never cover any part of them. */
const SOLID = "button, a, input, select, textarea, img, svg, video, canvas, [role=button], [role=tab], [data-island-avoid]";

type Span = [number, number];

/** Horizontal spans of the view taken by buttons, pictures and text in the band [top, bottom]. */
function obstacles(root: Element, top: number, bottom: number): Span[] {
  const out: Span[] = [];
  const hits = (r: DOMRect) => r.width > 0 && r.height > 0 && r.bottom > top && r.top < bottom;
  const range = document.createRange();
  const walk = (el: Element) => {
    const r = el.getBoundingClientRect();
    // Children stay in their parent's box here (cards clip their content), so a box off the band is skipped whole.
    if (!hits(r) && el !== root) return;
    if (el !== root && el.matches(SOLID)) {
      out.push([r.left, r.right]);
      return;
    }
    for (const n of el.childNodes) {
      if (n.nodeType === Node.ELEMENT_NODE) walk(n as Element);
      else if (n.nodeType === Node.TEXT_NODE && n.textContent?.trim()) {
        // The words themselves, not their box (a title takes the free room but its words are short), cut to the box.
        range.selectNodeContents(n);
        const t = range.getBoundingClientRect();
        if (hits(t)) out.push([Math.max(t.left, r.left), Math.min(t.right, r.right)]);
      }
    }
  };
  walk(root);
  return out;
}

/**
 * Keeps the islands off the view's buttons and text, whatever the view: "move" slides them sideways to the nearest
 * gap (or hides them while there is none), "hide" only hides them when they would cover something, "off" leaves them
 * over the view. Sets `--isl-dx` and `data-dodge="hide"` on the host; the motion is in islands.css. A view marks a
 * zone to keep clear with `data-island-avoid`.
 */
export function useIslandDodge(hostRef: RefObject<HTMLElement>, mode: IslandSettings["avoid"], active: string) {
  useEffect(() => {
    const host = hostRef.current;
    const view = host?.parentElement?.querySelector<HTMLElement>(":scope > .stage");
    if (!host || !view) return;
    let empty = true;
    let timer = 0;
    let last = 0;

    const reset = () => {
      host.style.removeProperty("--isl-dx");
      delete host.dataset.dodge;
    };

    const place = () => {
      const shown = [...host.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.offsetWidth > 0);
      if (!shown.length || mode === "off") {
        empty = true;
        reset();
        return;
      }
      for (const c of shown) ro.observe(c);
      const gap = parseFloat(getComputedStyle(host).columnGap) || 0;
      // Layout sizes, not boxes: entry animations and the hiding scale them.
      const w = shown.reduce((s, c) => s + c.offsetWidth, 0) + gap * (shown.length - 1);
      const parent = (host.offsetParent ?? document.body).getBoundingClientRect();
      const left = parent.left + host.offsetLeft;
      const top = parent.top + host.offsetTop;
      const width = host.offsetWidth;
      const home = left + (width - w) / 2;

      const taken = obstacles(view, top - MARGIN / 2, top + host.offsetHeight + MARGIN / 2)
        .map(([a, b]): Span => [a - MARGIN, b + MARGIN])
        .sort((p, q) => p[0] - q[0]);
      let best: number | null = null;
      if (mode === "hide") {
        best = taken.some(([a, b]) => a < home + w && b > home) ? null : home;
      } else {
        let from = left;
        for (const [a, b] of [...taken, [left + width, Infinity] as Span]) {
          const to = Math.min(a, left + width);
          if (to - from >= w) {
            const x = Math.min(Math.max(home, from), to - w);
            if (best === null || Math.abs(x - home) < Math.abs(best - home)) best = x;
          }
          from = Math.max(from, b);
        }
      }
      // Islands that just showed up land in their place at once (their own entry plays there); later moves slide,
      // hiding shrinks them away, room again brings them back.
      const snap = empty;
      empty = false;
      if (snap) host.style.transition = "none";
      if (best === null) host.dataset.dodge = "hide";
      else {
        delete host.dataset.dodge;
        host.style.setProperty("--isl-dx", `${Math.round(best - home)}px`);
      }
      if (snap) {
        void host.offsetWidth;
        host.style.removeProperty("transition");
      }
    };

    const schedule = () => {
      if (timer) return;
      timer = window.setTimeout(() => {
        timer = 0;
        last = Date.now();
        place();
      }, Math.max(0, THROTTLE_MS - (Date.now() - last)));
    };
    const ro = new ResizeObserver(schedule);
    const mo = new MutationObserver(schedule);
    mo.observe(view, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class", "hidden", "style"] });
    // An island coming or going is placed before it is painted, never first over a button.
    const come = new MutationObserver(place);
    // (Direct children only: faces moving inside a pill would run it on every word; resizes come through ro.)
    come.observe(host, { childList: true });
    ro.observe(view);
    ro.observe(host);
    place();
    return () => {
      mo.disconnect();
      come.disconnect();
      ro.disconnect();
      clearTimeout(timer);
      reset();
    };
  }, [mode, active]);
}
