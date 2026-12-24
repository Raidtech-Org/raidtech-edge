// EdgeFin's island (drawn by the hub, 0.16+): what plays on the chosen player while another view is on screen, with
// play / pause and, during an opening or the credits, a button to skip them.
import { tr, useLang } from "../../apps/widget/src/i18n.ts";
import { PauseIcon, PlayIcon } from "../../apps/widget/src/icons.tsx";
import type { IslandAction, IslandLeading, IslandSpec } from "../../apps/widget/src/modules/types.ts";
import { EdgeFinIcon, SkipIcon } from "./glyphs.tsx";
import { segmentAt } from "./map.ts";
import { HERE } from "./types.ts";
import { command, livePosition, pic, skipLabel, targetOf, useClock, useJellyfin } from "./store.ts";

/** Paused for longer, it is no longer going on: the island goes. */
export const PAUSED_MS = 10 * 60_000;

export function useJellyfinIsland(): IslandSpec | null {
  useLang();
  const s = useJellyfin();
  const n = s?.settings.island ? targetOf(s)?.now : undefined;
  // Every second when there is something to skip (the button comes and goes), else for the ring.
  const now = useClock(!!n, n?.segments.length && !n.paused ? 1000 : 15_000);
  if (!s || !n || (n.paused && now - n.at > PAUSED_MS)) return null;

  const position = livePosition(n, now);
  const segment = s.settings.skip && n.canSeek && !n.paused ? segmentAt(n, position) : undefined;
  const image = pic(n.poster);
  const icon: IslandLeading = { icon: () => <EdgeFinIcon /> };
  const toggle: IslandAction = {
    id: "playpause",
    icon: () => (n.paused ? <PlayIcon /> : <PauseIcon />),
    label: n.paused ? tr("Play", "Lecture") : tr("Pause", "Pause"),
    onTap: () => void command("playpause", !n.paused).catch(() => {}),
  };
  const skip: IslandAction[] = segment
    ? [{ id: "skip", icon: () => <SkipIcon />, label: skipLabel(segment.kind), onTap: () => void command("seek", segment.end).catch(() => {}) }]
    : [];
  return {
    key: `jf-${n.id}`,
    priority: "live",
    leading: image ? (n.square ? { image, round: false } : { image, round: false, poster: true }) : icon,
    backdrop: pic(n.backdrop),
    title: n.title,
    subtitle: n.paused ? tr("Paused", "En pause") : n.subtitle,
    // A film on this screen is waiting to be seen: a tap on the island brings it back, and it goes on.
    actions: s.target === HERE && s.here?.video ? [] : [...skip, toggle],
    slim: {
      leading: image ? { image, ring: n.duration ? position / n.duration : undefined } : icon,
      backdrop: undefined,
      title: undefined,
      subtitle: undefined,
      // The room is short: only what is worth a tap right now.
      actions: skip.length && s.target !== HERE ? skip : undefined,
    },
  };
}
