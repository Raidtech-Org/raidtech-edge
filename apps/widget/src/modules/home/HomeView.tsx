import { useRef } from "preact/hooks";
import { useNow } from "../../hooks.ts";
import { useIslandDodge } from "../discord/dodge.ts";
import { locale } from "../../i18n.ts";
import { AlertDot } from "../../shell/AlertDot.tsx";
import { useNav } from "../../shell/nav.ts";
import { NowPlayingCard } from "../media/MediaView.tsx";
import { useSystemStats } from "../system/SystemView.tsx";
import { useModules } from "../registry.ts";

export function HomeView() {
  const root = useRef<HTMLDivElement>(null);
  // Another Edge's island never covers a tile or the clock: it slides to a free spot, or hides.
  useIslandDodge(root);
  const now = useNow();
  const { go } = useNav();
  const stats = useSystemStats();
  // Every app, in the dock or not.
  const shortcuts = useModules().all.filter((m) => m.id !== "home");

  return (
    <div class="home" ref={root}>
      <div class="home-clock">
        <div class="clock">{now.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}</div>
        <div class="date">{now.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" })}</div>
        {stats && (
          <div class="chips">
            <span class="chip">CPU {Math.round(stats.cpu)}%</span>
            <span class="chip">RAM {Math.round((stats.memUsed / stats.memTotal) * 100)}%</span>
          </div>
        )}
        <NowPlayingCard />
      </div>
      <div class="home-modules">
        {shortcuts.map((m) => (
          <button key={m.id} class="module-card" onClick={() => go(m.id)}>
            <span class="module-card-icon">
              <m.icon />
              {m.useAlert && <AlertDot use={m.useAlert} />}
            </span>
            <span>{m.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
