import { useNow } from "../../hooks.ts";
import { locale } from "../../i18n.ts";
import { AlertDot } from "../../shell/AlertDot.tsx";
import { useNav } from "../../shell/nav.ts";
import { NowPlayingCard } from "../media/MediaView.tsx";
import { useSystemStats } from "../system/SystemView.tsx";
import { useModules } from "../registry.ts";

export function HomeView() {
  const now = useNow();
  const { go } = useNav();
  const stats = useSystemStats();
  // Every app, in the dock or not.
  const shortcuts = useModules().all.filter((m) => m.id !== "home");

  return (
    <div class="home">
      {/* The islands center on this panel rather than on the whole screen (dodge.ts). */}
      <div class="home-clock" data-island-home>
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
