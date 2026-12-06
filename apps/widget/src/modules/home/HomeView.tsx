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
  // Balanced rows: 8 apps sit 4 + 4, not 7 + 1. At most 7 per row.
  const n = shortcuts.length;
  const cols = Math.max(1, Math.ceil(n / Math.ceil(n / 7)));
  const date = now.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" });

  return (
    <div class="home">
      {/* The islands center on this panel rather than on the whole screen (dodge.ts). */}
      <div class="home-clock" data-island-home>
        <div class="clock">{now.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}</div>
        {/* Only the first letter: "Dimanche 6 décembre", the month stays lowercase in French. */}
        <div class="date">{date.charAt(0).toLocaleUpperCase(locale()) + date.slice(1)}</div>
        {stats && (
          <div class="home-stats">
            <span class="home-stats-dot" />
            <span>CPU {Math.round(stats.cpu)}%</span>
            <span>RAM {Math.round((stats.memUsed / stats.memTotal) * 100)}%</span>
          </div>
        )}
        <NowPlayingCard />
      </div>
      <div class="home-modules" style={{ "--cols": cols }}>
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
