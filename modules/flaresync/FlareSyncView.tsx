// FlareSync's tab inside RaiderFlare: RaiderFlare's frame (tabs, hints), and in it the user's ArcTracker account in
// ArcTracker's look, one sub-page at a time (segmented control), or the setup page until both keys work.
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { AddonHint, AddonViewProps } from "../../apps/widget/src/modules/types.ts";
import { useNow } from "../../apps/widget/src/hooks.ts";
import { tr, useLang } from "../../apps/widget/src/i18n.ts";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { SetupPage } from "./SetupPage.tsx";
import { clock, fetchedLabel, flareRequest, loadFlare, num, useFlare } from "./store.ts";
import type { FlareState } from "./types.ts";
import "./flaresync.css";

export type FlarePage = "home" | "needed" | "sell" | "quests" | "raids";

const PAGES: { id: FlarePage; label: () => string }[] = [
  { id: "home", label: () => tr("Home", "Accueil") },
  { id: "needed", label: () => tr("Needed items", "Objets requis") },
  { id: "sell", label: () => tr("Sell or recycle", "Vendre ou recycler") },
  { id: "quests", label: () => tr("Quests", "Quêtes") },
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

/** Placeholder body of a sub-page (its content comes with the pages themselves). */
function Pending({ title, line }: { title: string; line?: string }) {
  return (
    <div class="fs-card fs-pending">
      <h3 class="fs-title">{title}</h3>
      {line && <p class="fs-soft">{line}</p>}
    </div>
  );
}

function PageBody({ page, s }: { page: FlarePage; s: FlareState }) {
  const c = s.counters;
  switch (page) {
    case "home":
      return <Pending title={tr("Home", "Accueil")} line={c && tr(`${c.quests} quests in progress · ${c.ready} ready to hand in`, `${c.quests} quêtes en cours · ${c.ready} prêtes à rendre`)} />;
    case "needed":
      return <Pending title={tr("Needed items", "Objets requis")} line={c && tr(`${c.toFind} still to find over ${c.toFindItems} items`, `${c.toFind} encore à trouver sur ${c.toFindItems} objets`)} />;
    case "sell":
      return <Pending title={tr("Sell or recycle", "Vendre ou recycler")} line={c && tr(`Stash: ${c.stash} · ${num(c.stashValue)}`, `Coffre : ${c.stash} · ${num(c.stashValue)}`)} />;
    case "quests":
      return <Pending title={tr("Quests", "Quêtes")} line={tr(`${s.quests.length} open · ${s.completedQuests} completed`, `${s.quests.length} ouvertes · ${s.completedQuests} terminées`)} />;
    case "raids":
      return <Pending title={tr("Raids", "Raids")} line={tr(`${s.raids.length} recent raids`, `${s.raids.length} raids récents`)} />;
  }
}

export function FlareSyncView({ Frame }: AddonViewProps) {
  useLang();
  const s = useFlare();
  const now = useNow(15_000).getTime();
  const { toast } = useNav();
  const [page, setPage] = useState<FlarePage>(lastPage);
  const [busy, setBusy] = useState(false);

  // Tab opened: the hub refreshes by itself when its data is older than 2 minutes.
  useEffect(() => loadFlare(), []);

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

  if (!s)
    return (
      <Frame right={<span class="ar-updated">FlareSync</span>}>
        <div class="fs fs-center">
          <p class="fs-soft">{tr("Waiting for the hub…", "En attente du hub…")}</p>
          <p class="fs-credit">{credit()}</p>
        </div>
      </Frame>
    );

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

  const blocked = !!s.retryAt && s.retryAt > now;
  const hints: AddonHint[] = [
    {
      icon: <RefreshIcon />,
      label: blocked ? tr(`Refresh at ${clock(s.retryAt!)}`, `Actualiser à ${clock(s.retryAt!)}`) : tr("Refresh", "Actualiser"),
      disabled: busy || blocked,
      onPress: refresh,
    },
  ];
  const status = s.error
    ? tr(`Not updated: ${s.error}`, `Pas à jour : ${s.error}`)
    : s.fetchedAt
      ? fetchedLabel(s.fetchedAt, Date.now()) // `now` may be up to 15 s old: a fresh state would read "1 h" for 2 h
      : tr("Fetching your account…", "Récupération de ton compte…");
  const right = <span class={`ar-updated${s.error ? " error" : ""}`}>{status}</span>;

  return (
    <Frame hints={hints} right={right}>
      <div class={`fs${blocked ? " fs-blocked" : ""}`}>
        <header class="fs-head">
          <nav class="fs-seg" role="tablist">
            {PAGES.map((p) => (
              <button key={p.id} role="tab" aria-selected={p.id === page} class={p.id === page ? "on" : ""} onClick={() => go(p.id)}>
                {p.label()}
              </button>
            ))}
          </nav>
          {s.profile && (
            <span class="fs-profile">
              <strong>{s.profile.name}</strong>
              <em>{tr(`Level ${s.profile.level}`, `Niveau ${s.profile.level}`)}</em>
            </span>
          )}
        </header>
        <div class="fs-body">
          <PageBody page={page} s={s} />
        </div>
        <p class="fs-credit">{credit()}</p>
      </div>
    </Frame>
  );
}
