// Two made-up Edges the lab registers like any third-party Edge (window.RaidtechEdge.register):
//   "Test Edge"      gives any IslandSpec built from the scenario's `test` controls: every field, leading kind, tone,
//                    button kind and slim view a third-party Edge can give, so the islands are checked beyond the
//                    Store Edges' own states.
//   "Old-style Edge" gives only `Island` (a component drawing its own pill, as Edges for hubs older than 0.16 do),
//                    shown after the bar.
// Keep it current: a new IslandSpec field, leading kind, tone or action option gets a control here (and in
// scenario.ts's TestEdge, lab.tsx and covers.json); check.mjs fails until it does.
import { useEffect, useState } from "preact/hooks";
import { BellIcon, CheckIcon, CloseIcon, HangUpIcon, MicIcon, PhoneIcon, StarIcon } from "../../apps/widget/src/icons.tsx";
import type { IslandAction, IslandLeading, IslandSpec } from "../../apps/widget/src/modules/types.ts";
import type { Scenario, TestEdge } from "./scenario.ts";

export const TEST_ID = "lab-test";
export const LEGACY_ID = "lab-legacy";

let current: Scenario | undefined;
const listeners = new Set<() => void>();
/** The scenario changed: the made-up Edges draw again. */
export function setTestScenario(s: Scenario) {
  current = s;
  for (const l of listeners) l();
}
function useScenario() {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return current;
}

const T0 = Date.now();
const FACES = ["Alex", "Maya", "Jules"].map((name, i) => ({
  id: `t-${name}`,
  name,
  avatar: `/lab/av/${name.toLowerCase()}.svg`,
  speaking: i === 1,
}));

function leading(t: TestEdge): IslandLeading | undefined {
  switch (t.leading) {
    case "none":
      return undefined;
    case "faces":
      return { faces: FACES };
    case "image":
      return { image: "/lab/cover.svg" };
    case "round":
      return { image: "/lab/av/noa.svg", round: true };
    case "poster":
      return { image: "/lab/cover.svg", poster: true };
    case "ring":
      return { image: "/lab/av/noa.svg", round: true, ring: 0.6 };
    case "icon":
      return { icon: BellIcon };
    case "icon-color":
      return { icon: StarIcon, color: "#f2b33d" };
    case "meters":
      return {
        meters: [
          { value: 72, color: "#4fa3ff", label: "Shield" },
          { value: 45, color: "#3ecf8e", label: "Health" },
          { value: 18, color: "#f2b33d", label: "Fuel" },
        ],
      };
  }
}

function actions(t: TestEdge): IslandAction[] | undefined {
  const tap = () => {};
  switch (t.actions) {
    case "none":
      return undefined;
    case "plain":
      return [{ id: "done", icon: CheckIcon, label: "Done", onTap: tap }];
    case "pressed":
      return [{ id: "mic", icon: MicIcon, label: "Mute", pressed: true, onTap: tap }];
    case "danger":
      return [{ id: "stop", icon: CloseIcon, label: "Stop", tone: "danger", onTap: tap }];
    case "accept-pulse":
      return [
        { id: "no", icon: HangUpIcon, label: "Decline", tone: "leave", onTap: tap },
        { id: "yes", icon: PhoneIcon, label: "Answer", tone: "accept", pulse: true, onTap: tap },
      ];
    case "hold":
      return [{ id: "end", icon: HangUpIcon, label: "End", tone: "danger", onHold: tap, holdMs: 800, holdHint: "Hold to end" }];
    case "three":
      return [
        { id: "mic", icon: MicIcon, label: "Mute", onTap: tap },
        { id: "star", icon: StarIcon, label: "Save", onTap: tap },
        { id: "end", icon: HangUpIcon, label: "End", tone: "danger", onTap: tap },
      ];
  }
}

function spec(t: TestEdge): IslandSpec | null {
  if (!t.on) return null;
  const lead = leading(t);
  return {
    key: `test-${t.tone}-${t.priority}`,
    priority: t.priority,
    size: t.size,
    leading: lead,
    title: t.title ? "Harbor relay" : undefined,
    subtitle: t.subtitle ? "Signal from the north pier" : undefined,
    badge: t.badge || undefined,
    timer: t.timer ? T0 - 3 * 3_600_000 - 25 * 60_000 - 9_000 : undefined,
    timerShort: t.timer === "short" || undefined,
    live: t.live || undefined,
    backdrop: t.backdrop ? "/lab/hero.svg" : undefined,
    actions: actions(t),
    tone: t.tone || undefined,
    progress: t.progress || undefined,
    blur: t.blur || undefined,
    game: t.game || undefined,
    notify: t.notify || undefined,
    // Only the picture left while sharing the row (a round pill), or no slim view (the same as whole).
    slim: t.slim === "picture" && lead ? { title: undefined, subtitle: undefined, timer: undefined, actions: undefined } : undefined,
  };
}

function useTestIsland(): IslandSpec | null {
  const s = useScenario();
  return s ? spec(s.test) : null;
}

/** An old-style Edge's own pill: its author's look, not the islands' (made-up, as a third-party Edge would draw it). */
function LegacyIsland({ onOpen }: { onOpen(): void }) {
  const s = useScenario();
  if (!s?.legacy) return null;
  return (
    <button
      onClick={onOpen}
      style={{
        display: "flex",
        alignItems: "center",
        gap: "10px",
        height: "56px",
        padding: "0 22px 0 12px",
        border: "none",
        borderRadius: "28px",
        background: "#000",
        color: "#fff",
        font: "500 18px system-ui",
      }}
    >
      <span style={{ width: "32px", height: "32px", borderRadius: "50%", background: "#2f6f8f" }} />
      Lighthouse timer · 12:40
    </button>
  );
}

const Empty = () => <div />;

/** Registers both, as their scripts would once the Store's list is in. */
export function registerTestEdges() {
  const sdk = (window as unknown as { RaidtechEdge: { register(def: unknown): void } }).RaidtechEdge;
  sdk.register({ id: TEST_ID, View: Empty, useIsland: useTestIsland });
  sdk.register({ id: LEGACY_ID, View: Empty, Island: LegacyIsland });
}
