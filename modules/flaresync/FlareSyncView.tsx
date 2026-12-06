// FlareSync's tab inside RaiderFlare: RaiderFlare's frame (tabs, hints), and in it the user's ArcTracker account in
// RaiderFlare's look, one sub-page at a time (a menu on the left, as its map list), or the setup page until both keys
// work. No page scrolls: long lists turn pages.
import type { ComponentChildren } from "preact";
import { useEffect, useReducer, useState } from "preact/hooks";
import type { AddonHint, AddonViewProps } from "../../apps/widget/src/modules/types.ts";
import { useNow } from "../../apps/widget/src/hooks.ts";
import { tr, useLang } from "../../apps/widget/src/i18n.ts";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { Home } from "./pages/Home.tsx";
import { Needed } from "./pages/Needed.tsx";
import { Quests } from "./pages/Quests.tsx";
import { Projects } from "./pages/Projects.tsx";
import { Raids } from "./pages/Raids.tsx";
import { Research } from "./pages/Research.tsx";
import { Stash } from "./pages/Stash.tsx";
import { Upgrades } from "./pages/Upgrades.tsx";
import { SetupPage } from "./SetupPage.tsx";
import { clock, fetchedLabel, flareProblem, flareRequest, loadFlare, retryFlare, syncedLabel, useFlare } from "./store.ts";
import type { FlareState } from "./types.ts";
import "./flaresync.css";

export type FlarePage = "home" | "needed" | "quests" | "projects" | "research" | "upgrades" | "stash" | "raids";

const PAGES: { id: FlarePage; label: () => string }[] = [
  { id: "home", label: () => tr("Home", "Accueil") },
  { id: "needed", label: () => tr("Needed items", "Objets requis") },
  { id: "quests", label: () => tr("Quests", "Quêtes") },
  { id: "projects", label: () => tr("Projects", "Projets") },
  { id: "research", label: () => tr("Research", "Recherche") },
  { id: "upgrades", label: () => tr("Upgrades", "Améliorations") },
  { id: "stash", label: () => tr("Stash", "Réserve") },
  { id: "raids", label: () => tr("Raids", "Raids") },
];

/** The sub-page last shown, kept while the Edge runs (switching RaiderFlare's tabs remounts this view). */
let lastPage: FlarePage = "home";

export const credit = () =>
  tr(
    "Data: ArcTracker · unofficial add-on, not affiliated with ArcTracker or Embark Studios",
    "Données : ArcTracker · module non officiel, sans lien avec ArcTracker ni Embark Studios",
  );

const Svg = ({ children }: { children: ComponentChildren }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {children}
  </svg>
);
const RefreshIcon = () => (
  <Svg>
    <path d="M19.5 11A7.5 7.5 0 0 0 6 7.2L4.5 9M4.5 13A7.5 7.5 0 0 0 18 16.8l1.5-1.8" />
    <path d="M4.5 4.5V9H9M19.5 19.5V15H15" />
  </Svg>
);

/** "synced X ago" (else "fetched X ago", or the error): the only part that follows the clock, so it alone re-renders every 15 s. */
function Freshness({ s }: { s: FlareState }) {
  useLang();
  useNow(15_000);
  // Date.now(), not the tick: it may be up to 15 s old, and a fresh state would read "1 h" for 2 h.
  const status = s.error
    ? tr(`Not updated: ${s.error}`, `Pas à jour : ${s.error}`)
    : s.syncedAt
      ? syncedLabel(s.syncedAt, Date.now())
      : s.fetchedAt
        ? fetchedLabel(s.fetchedAt, Date.now())
        : tr("Fetching your account…", "Récupération de ton compte…");
  // Level, quests in progress, research, tracked items and raid totals also come from ARC Tracker's app on this PC.
  const local = s.localAt && !s.error ? tr(" · + ARC Tracker app", " · + appli ARC Tracker") : "";
  return <span class={`ar-updated${s.error ? " error" : ""}`}>{status}{local}</span>;
}

function PageBody({ page, s, go }: { page: FlarePage; s: FlareState; go(p: FlarePage): void }) {
  switch (page) {
    case "home":
      return <Home s={s} go={go} />;
    case "needed":
      return <Needed s={s} />;
    case "quests":
      return <Quests s={s} />;
    case "projects":
      return <Projects s={s} />;
    case "research":
      return <Research s={s} />;
    case "upgrades":
      return <Upgrades s={s} />;
    case "stash":
      return <Stash s={s} />;
    case "raids":
      return <Raids s={s} />;
  }
}

export function FlareSyncView({ Frame }: AddonViewProps) {
  useLang();
  const s = useFlare();
  const { toast } = useNav();
  const [page, setPage] = useState<FlarePage>(lastPage);
  const [busy, setBusy] = useState(false);
  const [, bump] = useReducer((n: number) => n + 1, 0);

  // Tab opened: the hub refreshes by itself when its data is older than 2 minutes.
  useEffect(() => loadFlare(), []);

  // No clock tick here (it would re-diff hundreds of cards): one re-render when a refresh block ends.
  const retryAt = s?.retryAt;
  useEffect(() => {
    const wait = retryAt ? retryAt - Date.now() : 0;
    if (wait <= 0) return;
    const t = window.setTimeout(() => bump(undefined), wait + 500);
    return () => window.clearTimeout(t);
  }, [retryAt]);

  const go = (p: FlarePage) => {
    lastPage = p;
    setPage(p);
  };

  const refresh = () => {
    setBusy(true);
    flareRequest("refresh")
      .then(
        (x) => x?.error && toast(x.error, "error"),
        (err: Error) => toast(err.message, "error"), // "Next refresh possible at HH:MM" and the like
      )
      .finally(() => setBusy(false));
  };

  if (!s) {
    const problem = flareProblem();
    if (!problem)
      return (
        <Frame right={<span class="ar-updated">FlareSync</span>}>
          <div class="fs fs-center">
            <p class="fs-soft">{tr("Waiting for the hub…", "En attente du hub…")}</p>
            <p class="fs-credit">{credit()}</p>
          </div>
        </Frame>
      );
    const hints: AddonHint[] = [{ icon: <RefreshIcon />, label: tr("Try again", "Réessayer"), onPress: retryFlare }];
    return (
      <Frame hints={hints} right={
          <span class="ar-updated error">
            {problem === "not-running" ? tr("FlareSync is not running", "FlareSync ne tourne pas") : tr("FlareSync does not answer", "FlareSync ne répond pas")}
          </span>
        }
      >
        <div class="fs fs-center">
          <div class="fs-down" role="alert">
            <strong>
              {problem === "not-running"
                ? tr("FlareSync is not running on the PC", "FlareSync ne tourne pas sur le PC")
                : tr("FlareSync on the PC does not answer", "FlareSync sur le PC ne répond pas")}
            </strong>
            <p>
              {problem === "not-running"
                ? tr(
                    "Raidtech Edge Hub could not start it. Its log says why; restarting the hub, or updating FlareSync in the Store, usually fixes it.",
                    "Raidtech Edge Hub n'a pas pu le démarrer. Son journal dit pourquoi ; redémarrer le hub, ou mettre à jour FlareSync dans le Store, règle en général le problème.",
                  )
                : tr(
                    "The hub is running but FlareSync did not reply. Try again in a moment; if it lasts, restart Raidtech Edge Hub.",
                    "Le hub tourne mais FlareSync n'a pas répondu. Réessaie dans un instant ; si ça dure, redémarre Raidtech Edge Hub.",
                  )}
            </p>
            <button class="fs-cta" onClick={retryFlare}>
              {tr("Try again", "Réessayer")}
            </button>
          </div>
          <p class="fs-credit">{credit()}</p>
        </div>
      </Frame>
    );
  }

  if (s.setup !== "ok") {
    // "Enter my keys" is the page's own button; the hints only offer to check the keys again.
    const hints: AddonHint[] = [{ icon: <RefreshIcon />, label: tr("Try again", "Réessayer"), disabled: busy, onPress: refresh }];
    return (
      <Frame hints={hints} right={<span class="ar-updated error">{tr("Not connected to ArcTracker", "Pas connecté à ArcTracker")}</span>}>
        <div class="fs">
          <SetupPage state={s} />
          <p class="fs-credit">{credit()}</p>
        </div>
      </Frame>
    );
  }

  const blocked = !!s.retryAt && s.retryAt > Date.now();
  const hints: AddonHint[] = [
    {
      icon: <RefreshIcon />,
      label: blocked ? tr(`Refresh at ${clock(s.retryAt!)}`, `Actualiser à ${clock(s.retryAt!)}`) : tr("Refresh", "Actualiser"),
      disabled: busy || blocked,
      onPress: refresh,
    },
  ];
  // The account's name (and level, when ArcTracker knows it) beside the freshness: the menu keeps the height.
  const right = (
    <span class="fs-right">
      {s.profile?.name && (
        <span class="fs-who">
          <strong>{s.profile.name}</strong>
          {!!s.profile.level && <span class="ar-tag">{tr(`Level ${s.profile.level}`, `Niveau ${s.profile.level}`)}</span>}
        </span>
      )}
      <Freshness s={s} />
    </span>
  );

  // A count beside a page's name when it has something waiting.
  const badge: Partial<Record<FlarePage, number>> = {
    needed: s.counters?.toFindItems ?? s.needed.length,
    quests: s.counters?.ready ?? s.quests.filter((q) => q.ready).length,
    research: s.research?.filter((r) => r.state === "available" && r.kind === "perk").length,
    upgrades: s.upgrades?.filter((u) => u.ready).length,
  };

  return (
    <Frame hints={hints} right={right}>
      <div class={`fs fs-app${blocked ? " fs-blocked" : ""}`}>
        <aside class="fs-side">
          <nav class="ar-dests fs-nav" role="tablist">
            {PAGES.map((p) => (
              <button key={p.id} role="tab" aria-selected={p.id === page} class={`ar-dest${p.id === page ? " on" : ""}`} onClick={() => go(p.id)}>
                <span class="ar-dest-dot" />
                <span class="ar-dest-name">{p.label()}</span>
                {!!badge[p.id] && <em class={`fs-badge${p.id === "quests" ? " ready" : ""}`}>{badge[p.id]}</em>}
              </button>
            ))}
          </nav>
        </aside>
        <div class="fs-body">
          <PageBody page={page} s={s} go={go} />
          <p class="fs-credit fs-credit-corner">{credit()}</p>
        </div>
      </div>
    </Frame>
  );
}
