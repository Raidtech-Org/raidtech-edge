import type { RefObject } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type { IslandSettings } from "@raidtech/protocol";

/** Room kept around the islands, in screen pixels. */
const MARGIN = 12;
/** At most one layout pass this often: views change a lot (speakers, timers) and the Xeneon is slow. */
const THROTTLE_MS = 250;
/** Things the finger or the eye needs whole: the islands never cover any part of them. */
const SOLID = "button, a, input, select, textarea, img, svg, video, canvas, [role=button], [role=tab], [data-island-avoid]";

type Span = [number, number];

/** Pictures that can be a backdrop: one bigger than half the view in both ways is behind the view, not in it. */
const PICTURE = "img, svg, video, canvas";

/**
 * Decoration the islands may cover: hidden from screen readers and not touchable (RaiderFlare's radar behind its view),
 * or a picture as big as a backdrop. `data-island-avoid` always counts.
 */
function decorative(el: Element, r: DOMRect, view: DOMRect) {
  if (el.hasAttribute("data-island-avoid")) return false;
  if (el.getAttribute("aria-hidden") === "true" && getComputedStyle(el).pointerEvents === "none") return true;
  return el.matches(PICTURE) && r.width > view.width / 2 && r.height > view.height / 2;
}

/** Horizontal spans of the view taken by buttons, pictures and text in the band [top, bottom]. */
function obstacles(root: Element, top: number, bottom: number): Span[] {
  const out: Span[] = [];
  const hits = (r: DOMRect) => r.width > 0 && r.height > 0 && r.bottom > top && r.top < bottom;
  const range = document.createRange();
  const box = root.getBoundingClientRect();
  const walk = (el: Element) => {
    const r = el.getBoundingClientRect();
    // Children stay in their parent's box here (cards clip their content), so a box off the band is skipped whole.
    if (!hits(r) && el !== root) return;
    if (el !== root && decorative(el, r, box)) return;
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
 * zone to keep clear with `data-island-avoid`, and the part the islands center on with `data-island-home`.
 */
export function useIslandDodge(hostRef: RefObject<HTMLElement>, mode: IslandSettings["avoid"], active: string, onRoom?: (w: number) => void) {
  const again = useRef<() => void>();
  // The widest free gap of the band, for the islands to fit in it (compact) rather than hide (0.16.9+).
  const room = useRef(onRoom);
  room.current = onRoom;
  // Another view: the islands slide from where they are to their new place (no reset, no snap). Placed at once, then
  // once more when the view's entry has settled.
  useEffect(() => {
    again.current?.();
    const t = window.setTimeout(() => again.current?.(), 400);
    return () => clearTimeout(t);
  }, [active]);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let empty = true;
    let timer = 0;
    let last = 0;
    /** The view on screen: `.stage` is a new element for each Edge shown, so it is looked up on each pass. */
    let view: HTMLElement | null = null;

    const reset = () => {
      host.style.removeProperty("--isl-dx");
      delete host.dataset.dodge;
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

    /** Watches the view now on screen (a change in it, its size, the end of its entry: measure again). */
    const bind = () => {
      const now = host.parentElement?.querySelector<HTMLElement>(":scope > .stage") ?? null;
      if (now === view) return view;
      if (view) {
        mo.disconnect();
        ro.unobserve(view);
        view.removeEventListener("animationend", schedule);
        view.removeEventListener("transitionend", schedule);
      }
      view = now;
      if (view) {
        mo.observe(view, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class", "hidden", "style"] });
        ro.observe(view);
        // A view sliding or fading in is measured mid-way: once it has settled, measure again.
        view.addEventListener("animationend", schedule);
        view.addEventListener("transitionend", schedule);
      }
      return view;
    };

    const place = () => {
      const v = bind();
      // (The out-of-sight measuring copies are not the islands.)
      const shown = [...host.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.offsetWidth > 0 && !c.hasAttribute("data-isl-measure"));
      if (!v || !shown.length || mode === "off") {
        empty = true;
        reset();
        room.current?.(Infinity);
        return;
      }
      for (const c of shown) ro.observe(c);
      // Layout sizes, not boxes: entry animations and the hiding scale them. Measured where the row really lays them
      // out (an old-style Edge's empty box still takes a gap in it), not assumed to be in the middle. The bar gives the
      // width it is sliding to (`data-w`): placed for where it ends, not chased frame by frame while it slides.
      const end = (c: HTMLElement) => Number(c.dataset.w) || c.offsetWidth;
      const left0 = (c: HTMLElement) => c.offsetLeft + (c.offsetWidth - end(c)) / 2;
      const start = Math.min(...shown.map(left0));
      const w = Math.max(...shown.map((c) => left0(c) + end(c))) - start;
      const parent = (host.offsetParent ?? document.body).getBoundingClientRect();
      const left = parent.left + host.offsetLeft;
      const top = parent.top + host.offsetTop;
      const width = host.offsetWidth;
      // Their place: the middle of the host, or of the part of the view marked `data-island-home` (Home's info panel).
      const anchor = v.querySelector("[data-island-home]")?.getBoundingClientRect();
      const middle = anchor && anchor.width > 0 ? anchor.left + anchor.width / 2 : left + width / 2;
      const home = Math.min(Math.max(middle - w / 2, left), left + width - w);

      const taken = obstacles(v, top - MARGIN / 2, top + host.offsetHeight + MARGIN / 2)
        .map(([a, b]): Span => [a - MARGIN, b + MARGIN])
        .sort((p, q) => p[0] - q[0]);
      let best: number | null = null;
      if (mode === "hide") {
        best = taken.some(([a, b]) => a < home + w && b > home) ? null : home;
        room.current?.(Infinity);
      } else {
        let from = left;
        let widest = 0;
        for (const [a, b] of [...taken, [left + width, Infinity] as Span]) {
          const to = Math.min(a, left + width);
          widest = Math.max(widest, to - from);
          if (to - from >= w) {
            const x = Math.min(Math.max(home, from), to - w);
            if (best === null || Math.abs(x - home) < Math.abs(best - home)) best = x;
          }
          from = Math.max(from, b);
        }
        room.current?.(widest);
      }
      // Islands that just showed up land in their place at once (their own entry plays there); later moves slide,
      // a change of view included, hiding shrinks them away, room again brings them back.
      const snap = empty;
      empty = false;
      if (snap) host.style.transition = "none";
      if (best === null) host.dataset.dodge = "hide";
      else {
        delete host.dataset.dodge;
        // The shift is from where the row lays them out.
        host.style.setProperty("--isl-dx", `${Math.round(best - (left + start))}px`);
      }
      if (snap) {
        void host.offsetWidth;
        host.style.removeProperty("transition");
      }
    };

    // An island coming or going is placed before it is painted, never first over a button.
    const come = new MutationObserver(place);
    // (Direct children only: faces moving inside a pill would run it on every word; resizes come through ro.)
    come.observe(host, { childList: true });
    ro.observe(host);
    again.current = place;
    place();
    return () => {
      again.current = undefined;
      if (view) {
        view.removeEventListener("animationend", schedule);
        view.removeEventListener("transitionend", schedule);
      }
      mo.disconnect();
      come.disconnect();
      ro.disconnect();
      clearTimeout(timer);
      reset();
    };
  }, [mode]);
}