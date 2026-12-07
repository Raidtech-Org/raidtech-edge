// Cartouches: a rack of cartridges (the cover is the label) and a console. A tap sends the cartridge in an arc over to
// the console, where it drops into the slot on top and stays plugged in, sticking out; the console's face has Sheet and
// Play on the left and a preview screen (the game's art, name and playtime) on the right. A cartridge already in the
// slot pops out and flies back to its place in the rack. A cartridge never launches anything on its own.
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { tr } from "../../../apps/widget/src/i18n.ts";
import { formatDuration } from "../format.ts";
import type { GameView } from "../types.ts";
import { type Fit, fitRack } from "../viewlogic.ts";
import { Banner } from "./banner.tsx";
import { Inspect, useHold } from "./inspect.tsx";
import { Badges, Cover, inClass, SessionClock } from "./parts.tsx";
import type { ViewProps } from "./types.ts";

/**
 * The cartridge: grip ridges, the cover as its label, the name under it, contacts at the bottom. A favourite is a
 * gold edition: a gold shell, and a foil label a rainbow glint crosses now and then.
 */
function Cartridge({ game, running, since }: { game: GameView; running: boolean; since: number }) {
  return (
    <span class={`ep-cartridge${game.favorite ? " fav" : ""}`}>
      <span class="ep-cart-body">
        <span class="ep-cart-grip" />
        <span class="ep-cart-label">
          {game.favorite && <span class="ep-cart-foil" aria-hidden="true" />}
          <span class="ep-cover">
            <Cover game={game} small />
            <Badges game={game} />
            {running && (
              <span class="ep-playing">
                <i class="ep-dot" />
                {tr("Playing", "En jeu")} · <SessionClock since={since} />
              </span>
            )}
          </span>
        </span>
        <span class="ep-cart-name">{game.name}</span>
        <span class="ep-cart-pins" />
      </span>
    </span>
  );
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** An element's box in the stage's coordinates. */
const boxIn = (el: Element, stage: Element): Box => {
  const r = el.getBoundingClientRect();
  const s = stage.getBoundingClientRect();
  return { left: r.left - s.left, top: r.top - s.top, width: r.width, height: r.height };
};

/**
 * Keyframes (translate + scale from the element's own box, origin top left) for a flight from `from` to `to` along an
 * arc that rises `lift` px above the higher of the two, the last part straight down by `drop` px (into the slot) or,
 * reversed for an eject, straight up first. `room` is how far above `to` it may go before it is clipped. It flies in
 * front of the console and only goes behind it for the drop (z-index 3, then 1: the console's body is 2).
 */
function arc(from: Box, to: Box, lift: number, drop: number, room: number, reverse: boolean): Keyframe[] {
  const dx = from.left - to.left;
  const dy = from.top - to.top;
  const s = from.width / Math.max(1, to.width);
  drop = Math.max(0, Math.min(drop, room));
  const peak = Math.max(-room, Math.min(dy, -drop) - lift);
  // Many frames sampled at even times, the easing baked into where each one sits on the path (the animation itself
  // runs linear): no corners between keyframes, no speed jump between the flight and the drop.
  const frames: Keyframe[] = [];
  const N = 32;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    let x = 0;
    let y = 0;
    let k = 1;
    let kk = 1;
    if (u <= FLY) {
      const t = easeInOut(u / FLY);
      // Quadratic curve from the start to just above the slot.
      x = (1 - t) ** 2 * dx + 2 * (1 - t) * t * (dx * 0.4);
      y = (1 - t) ** 2 * dy + 2 * (1 - t) * t * peak + t * t * -drop;
      k = 1 + (s - 1) * (1 - t);
      // Lifted toward the viewer mid-flight (reads as a jump even when there is no room to rise), around its centre.
      kk = k * (1 + 0.14 * Math.sin(Math.PI * t));
    } else {
      // Straight down into the slot, a touch too deep then back: it clicks in.
      y = -drop * (1 - easeOutBack((u - FLY) / (1 - FLY)));
    }
    const cx = x - ((kk - k) * to.width) / 2;
    const cy = y - ((kk - k) * to.height) / 2;
    frames.push({
      offset: u,
      transform: `translate(${cx.toFixed(2)}px, ${cy.toFixed(2)}px) scale(${kk.toFixed(4)})`,
      zIndex: u <= FLY ? 3 : 1,
    });
  }
  if (!reverse) return frames;
  // Ejecting: the same path backwards (it pops up out of the slot, then the arc to the rack).
  return frames.reverse().map((f) => ({ ...f, offset: 1 - (f.offset as number) }));
}

/** Share of the time spent on the arc; the rest is the drop into the slot. */
const FLY = 0.72;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const easeOutBack = (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;

const FLIGHT_MS = 400;
/** Standing, the narrowest a cartridge in the rack gets (as many columns as fit at this width). */
const STANDING_MIN = 120;


export function Cartridges({ games, running, calm, memory, open, play, busy }: ViewProps) {
  const stage = useRef<HTMLDivElement>(null);
  const rack = useRef<HTMLDivElement>(null);
  const seat = useRef<HTMLButtonElement>(null);
  // The cartridge just tapped (it flies in), and the one it pushed out (a copy flies back to the rack).
  const [flying, setFlying] = useState<{ id: string; from: Box } | null>(null);
  const [ejecting, setEjecting] = useState<{ game: GameView; from: Box } | null>(null);
  const ghost = useRef<HTMLSpanElement>(null);
  const [, redraw] = useState(0);
  // Easter egg: a cartridge held down in the rack opens big (see inspect.tsx).
  const [inspecting, setInspecting] = useState<string | null>(null);
  const hold = useHold(setInspecting);

  // The cartridges' size in the rack, from the number of games and the room the console leaves: lying, rows that
  // scroll sideways (at least --max-rows rows' size); standing, columns that scroll down (at least the size of as many
  // 120 px columns as fit). The one in the console keeps its own size.
  const [fit, setFit] = useState<(Fit & { standing: boolean }) | null>(null);
  useLayoutEffect(() => {
    const st = stage.current;
    const el = rack.current;
    if (!st || !el) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      const pad = (a: string, b: string) => parseFloat(cs.getPropertyValue(a)) + parseFloat(cs.getPropertyValue(b));
      const w = el.clientWidth - pad("padding-left", "padding-right");
      const h = el.clientHeight - pad("padding-top", "padding-bottom");
      const gap = parseFloat(cs.columnGap) || 0;
      const standing = st.clientWidth < st.clientHeight;
      const f = standing
        ? fitRack(games.length, h, w, gap, Math.max(1, Math.floor((w + gap) / (STANDING_MIN + gap))), 14 / 9)
        : fitRack(games.length, w, h, gap, Number(cs.getPropertyValue("--max-rows")) || 2);
      const next = { ...f, standing };
      setFit((o) => (o?.rows === next.rows && o.h === next.h && o.standing === standing ? o : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(st);
    return () => ro.disconnect();
  }, [games.length]);

  // Back from a sheet: the rack where it was (one axis scrolls, the other clamps to 0).
  useLayoutEffect(() => {
    const el = rack.current;
    if (el && memory.scroll) {
      el.scrollLeft = memory.scroll;
      el.scrollTop = memory.scroll;
    }
  }, []);

  // The slot holds a game id; if that game is gone the slot is empty.
  const inSlot = games.find((g) => g.id === memory.slot);
  const isRun = !!inSlot && running?.id === inSlot.id;

  const itemOf = (id: string) => rack.current?.querySelector(`[data-id="${CSS.escape(id)}"]`) ?? null;

  const insert = (g: GameView, e: MouseEvent) => {
    if (g.id === memory.slot || !stage.current) return;
    const from = boxIn(e.currentTarget as Element, stage.current);
    if (inSlot && seat.current && !calm) setEjecting({ game: inSlot, from: boxIn(seat.current, stage.current) });
    memory.slot = g.id;
    setFlying(calm ? null : { id: g.id, from });
    redraw((k) => k + 1);
  };
  /** EJECT: the cartridge pops out and flies back to its place in the rack; the slot is empty. */
  const eject = () => {
    if (!inSlot || !stage.current) return;
    if (seat.current && !calm) setEjecting({ game: inSlot, from: boxIn(seat.current, stage.current) });
    memory.slot = undefined;
    setFlying(null);
    redraw((k) => k + 1);
  };

  /**
   * For a cartridge in the slot at `b`: how far it can rise before the view clips it (the view's top, not the rack's:
   * the header row above is room too), and how far it has to drop so its hidden part clears the console's top edge
   * before it goes behind it.
   */
  const slotPath = (b: Box) => {
    const st = stage.current!;
    const view = st.closest(".ep") ?? st;
    const room = b.top + st.getBoundingClientRect().top - view.getBoundingClientRect().top - 4;
    const body = st.querySelector(".ep-cbody");
    const hidden = body ? b.top + b.height - boxIn(body, st).top : 0;
    return { lift: Math.max(60, b.height * 0.25), drop: Math.max(hidden + 10, b.height * 0.3), room };
  };

  // Fly the new cartridge in: from its place in the rack, over in an arc in front of everything, then down into the slot.
  useLayoutEffect(() => {
    const el = seat.current;
    if (!flying || !el || !stage.current || el.dataset.id !== flying.id) return;
    const to = boxIn(el, stage.current);
    const p = slotPath(to);
    const a = el.animate(arc(flying.from, to, p.lift, p.drop, p.room, false), {
      duration: FLIGHT_MS,
      easing: "linear",
      delay: ejecting ? 120 : 0,
      fill: "backwards",
    });
    a.onfinish = a.oncancel = () => setFlying(null);
    return () => a.cancel();
  }, [flying]);

  // Fly the old one back to its place in the rack, then let the rack show it again.
  useLayoutEffect(() => {
    const el = ghost.current;
    if (!ejecting || !el || !stage.current) return;
    const item = itemOf(ejecting.game.id);
    if (!item) return setEjecting(null);
    const to = boxIn(item, stage.current);
    const p = slotPath(ejecting.from);
    const a = el.animate(arc(to, ejecting.from, p.lift, p.drop, p.room, true), {
      duration: FLIGHT_MS,
      easing: "linear",
      fill: "forwards",
    });
    a.onfinish = a.oncancel = () => setEjecting(null);
    return () => a.cancel();
  }, [ejecting]);

  const played = inSlot?.playtimeMin === undefined ? "—" : formatDuration(inSlot.playtimeMin);
  const playLabel = isRun ? tr("Bring to front", "Mettre devant") : tr("Play", "Jouer");

  return (
    <div class="ep-cart" ref={stage}>
      <div
        class="ep-rack"
        ref={rack}
        style={
          !fit
            ? undefined
            : fit.standing
              ? { gridTemplateColumns: `repeat(${fit.rows}, ${fit.h}px)` }
              : { "--rows": fit.rows, "--cart-h": `${fit.h}px` }
        }
        onScroll={(e) => {
          const el = e.currentTarget;
          // A late event from a rack already gone (a sheet opened) would read 0.
          if (el.isConnected) memory.scroll = Math.max(el.scrollLeft, el.scrollTop);
        }}
      >
        {games.map((g, i) => {
          // Its place stays empty while it is in the console or flying back.
          const away = g.id === inSlot?.id || g.id === ejecting?.game.id;
          return (
            <button
              key={g.id}
              data-id={g.id}
              class={`ep-rack-item${inClass(i)} ep-press${running?.id === g.id ? " running" : ""}${away ? " away" : ""}`}
              style={{ "--i": i }}
              aria-label={g.name}
              aria-pressed={g.id === inSlot?.id}
              {...hold.bind(g.id)}
              // The click that ends a long press opened the card: it does not insert the cartridge.
              onClick={(e) => !hold.fired() && insert(g, e)}
            >
              <Cartridge game={g} running={running?.id === g.id} since={running?.since ?? 0} />
            </button>
          );
        })}
      </div>

      <div class="ep-console">
        <div class="ep-seat-zone">
          {inSlot && (
            // A tap on the cartridge sticking out pulls it out, like EJECT.
            <button
              key={inSlot.id}
              ref={seat}
              data-id={inSlot.id}
              class={`ep-seat${isRun ? " running" : ""}`}
              aria-label={`${tr("Eject", "Éjecter")} ${inSlot.name}`}
              onClick={eject}
            >
              <Cartridge game={inSlot} running={isRun} since={running?.since ?? 0} />
            </button>
          )}
        </div>
        <div class={`ep-cbody${inSlot ? " loaded" : ""}`}>
          <span class="ep-cridges" aria-hidden="true" />
          <span class="ep-cslot" aria-hidden="true" />
          {/* The flap closes over an empty slot and swings up when a cartridge goes in. */}
          <span class="ep-cflap" aria-hidden="true" />
          <div class="ep-ctop" aria-hidden="true">
            <span class="ep-clogo">EDGESTART</span>
            <span class="ep-cpower">
              <i />
              POWER
            </span>
          </div>
          <div class="ep-cface">
            <button class="ep-cbtn sheet ep-press" onClick={() => inSlot && open(inSlot.id)} disabled={!inSlot} aria-label={tr("Sheet", "Fiche")}>
              <span class="ep-led" />
              <span>{tr("Sheet", "Fiche")}</span>
            </button>
            <button class={`ep-cbtn play ep-press${isRun ? " front" : ""}`} onClick={() => inSlot && play(inSlot)} disabled={!inSlot || busy} aria-label={playLabel}>
              <span class="ep-led" />
              <span>{playLabel}</span>
            </button>
            <div class={`ep-screen${inSlot ? " on" : ""}`}>
              {inSlot ? (
                <>
                  <span key={inSlot.id} class="ep-screen-art">
                    <Banner game={inSlot} src={[inSlot.hero, inSlot.header]} />
                  </span>
                  <span class="ep-screen-text">
                    <strong>{inSlot.name}</strong>
                    <small>
                      {isRun ? (
                        <>
                          <i class="ep-dot" /> {tr("Playing", "En jeu")} · <SessionClock since={running?.since ?? 0} />
                        </>
                      ) : (
                        `${tr("Playtime", "Temps de jeu")} · ${played}`
                      )}
                    </small>
                  </span>
                  {/* When the cartridge lands: a band of light sweeps the screen and the glass glints (once). */}
                  <span key={`sweep-${inSlot.id}`} class="ep-screen-sweep" aria-hidden="true" />
                  <span key={`glint-${inSlot.id}`} class="ep-screen-glint" aria-hidden="true" />
                </>
              ) : (
                <span class="ep-screen-empty">{tr("Insert a cartridge", "Insère une cartouche")}</span>
              )}
            </div>
          </div>
          <div class="ep-cbottom">
            <span class="ep-cports" aria-hidden="true">
              <i />
              <i />
            </span>
            <span class="ep-ckeys">
              <button class="ep-ckey ep-press" onClick={eject} disabled={!inSlot} aria-label={tr("Eject", "Éjecter")}>
                EJECT
              </button>
              <span class="ep-ckey" aria-hidden="true">
                RESET
              </span>
            </span>
            <span class="ep-cvents" aria-hidden="true" />
          </div>
          <span class="ep-cband" aria-hidden="true">
            EDGESTART · 8 BITS
          </span>
        </div>
      </div>

      {(() => {
        const g = inspecting ? games.find((x) => x.id === inspecting) : undefined;
        return (
          g && (
            <Inspect game={g} onClose={() => setInspecting(null)}>
              <Cartridge game={g} running={running?.id === g.id} since={running?.since ?? 0} />
            </Inspect>
          )
        );
      })()}

      {ejecting && (
        <span
          ref={ghost}
          class="ep-cart-ghost"
          style={{ left: `${ejecting.from.left}px`, top: `${ejecting.from.top}px`, width: `${ejecting.from.width}px`, height: `${ejecting.from.height}px` }}
        >
          <Cartridge game={ejecting.game} running={false} since={0} />
        </span>
      )}
    </div>
  );
}
