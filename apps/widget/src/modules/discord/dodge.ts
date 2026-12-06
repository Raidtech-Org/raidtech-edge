import type { RefObject } from "preact";
import { useEffect } from "preact/hooks";
import "./dodge.css";

/** Room kept around another Edge's island, in screen pixels. */
const MARGIN = 12;
/** At most one layout pass this often: EdgeCord changes a lot (speakers, timer) and the Xeneon is slow. */
const THROTTLE_MS = 250;
/** Things the finger or the eye needs whole: the island never covers any part of them. */
const SOLID = "button, a, input, select, textarea, img, svg, video, canvas, [role=button], [role=tab]";

type Span = [number, number];

/** Horizontal spans of EdgeCord taken by buttons, images and text in the band [top, bottom]. */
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
        // The text itself, not its box (a title takes the free room but its words are short), cut to the box (ellipsis).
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
 * Another Edge's island (a raid, a game running, a FlareSync pop-up, a call) sits at the top of the screen, over the
 * view (EdgeCord's header, the home screen's tiles). The view never moves for it: the islands slide sideways to the
 * nearest gap with no button or text under them, and hide (shrink away) while there is none. Shared by EdgeCord and
 * the home screen; the motion is in dodge.css.
 */
export function useIslandDodge(root: RefObject<HTMLElement>) {
  useEffect(() => {
    const view = root.current;
    const islands = view?.closest(".shell")?.querySelector<HTMLElement>(":scope > .islands");
    if (!view || !islands) return;
    let empty = true;
    let timer = 0;
    let last = 0;
    const schedule = () => {
      if (timer) return;
      timer = window.setTimeout(() => {
        timer = 0;
        last = Date.now();
        place();
      }, Math.max(0, THROTTLE_MS - (Date.now() - last)));
    };
    const ro = new ResizeObserver(schedule);

    const place = () => {
      const shown = [...islands.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.offsetWidth > 0);
      if (!shown.length) {
        empty = true;
        islands.style.removeProperty("--isl-dx");
        delete islands.dataset.dodge;
        return;
      }
      // Each island resizes on its own (a message, a longer name): watch them too.
      for (const c of shown) ro.observe(c);
      const gap = parseFloat(getComputedStyle(islands).columnGap) || 0;
      // Layout sizes, not boxes: the islands' own entry animations and the hiding scale them.
      const w = shown.reduce((s, c) => s + c.offsetWidth, 0) + gap * (shown.length - 1);
      const h = Math.max(...shown.map((c) => c.offsetHeight));
      const parent = (islands.offsetParent ?? document.body).getBoundingClientRect();
      const left = parent.left + islands.offsetLeft;
      const top = parent.top + islands.offsetTop;
      const width = islands.offsetWidth;
      const home = left + (width - w) / 2;

      const taken = obstacles(view, top - MARGIN / 2, top + h + MARGIN / 2)
        .map(([a, b]): Span => [a - MARGIN, b + MARGIN])
        .sort((p, q) => p[0] - q[0]);
      let best: number | null = null;
      let from = left;
      for (const [a, b] of [...taken, [left + width, Infinity] as Span]) {
        const to = Math.min(a, left + width);
        if (to - from >= w) {
          const x = Math.min(Math.max(home, from), to - w);
          if (best === null || Math.abs(x - home) < Math.abs(best - home)) best = x;
        }
        from = Math.max(from, b);
      }
      // An island that just showed up lands in its place at once (its own entry animation plays there); later moves
      // slide, hiding shrinks it away, room again brings it back.
      const snap = empty;
      empty = false;
      if (snap) islands.style.transition = "none";
      if (best === null) {
        islands.dataset.dodge = "hide";
      } else {
        delete islands.dataset.dodge;
        islands.style.setProperty("--isl-dx", `${Math.round(best - home)}px`);
      }
      if (snap) {
        void islands.offsetWidth;
        islands.style.removeProperty("transition");
      }
    };

    const mo = new MutationObserver(schedule);
    mo.observe(view, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class", "hidden", "style"] });
    // An island coming or going is placed before it is painted, never first over a button.
    const come = new MutationObserver(place);
    come.observe(islands, { childList: true, subtree: true });
    ro.observe(view);
    ro.observe(islands);
    place();
    return () => {
      mo.disconnect();
      come.disconnect();
      ro.disconnect();
      clearTimeout(timer);
      islands.style.removeProperty("--isl-dx");
      delete islands.dataset.dodge;
    };
  }, []);
}
