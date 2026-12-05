// Until both ArcTracker keys work: what to create on arctracker.io (exact menu names), the scopes to tick, what is
// wrong now, and a button that opens keys.json in Notepad on the PC. Key values never come to the Edge.
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { tr } from "../../apps/widget/src/i18n.ts";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { flareRequest, txt } from "./store.ts";
import { SCOPES, type FlareSetup, type FlareState } from "./types.ts";

const TITLES: Record<Exclude<FlareSetup, "ok">, () => string> = {
  "keys-missing": () => tr("Connect your ArcTracker account", "Connecte ton compte ArcTracker"),
  "keys-invalid": () => tr("keys.json needs a fix", "keys.json est à corriger"),
  "app-key-rejected": () => tr("ArcTracker refused the app key", "ArcTracker a refusé la clé de l'app"),
  "user-key-rejected": () => tr("ArcTracker refused your personal key", "ArcTracker a refusé ta clé personnelle"),
  "scope-missing": () => tr("Your personal key lacks scopes", "Il manque des droits à ta clé personnelle"),
};

/** Which step a problem points at. */
const PROBLEM_STEP: Record<Exclude<FlareSetup, "ok">, number | undefined> = {
  "keys-missing": undefined,
  "keys-invalid": 3,
  "app-key-rejected": 1,
  "user-key-rejected": 2,
  "scope-missing": 2,
};

/** Shown when the hub sent no detail of its own. */
const fallbackDetail = (s: FlareState): string | undefined => {
  switch (s.setup) {
    case "app-key-rejected":
      return tr("Check the app key (appKey, arc_k1_…) on ArcTracker's Developer Dashboard.", "Vérifie la clé de l'app (appKey, arc_k1_…) sur le Developer Dashboard d'ArcTracker.");
    case "user-key-rejected":
      return tr("Create a new personal key (userKey, arc_u1_…) in Settings → Developer access.", "Crée une nouvelle clé personnelle (userKey, arc_u1_…) dans Settings → Developer access.");
    case "scope-missing":
      return s.missingScopes?.length
        ? tr(`Missing: ${s.missingScopes.join(", ")}. Create a key with every scope below.`, `Manquent : ${s.missingScopes.join(", ")}. Crée une clé avec tous les droits ci-dessous.`)
        : tr("Create a key with every scope below.", "Crée une clé avec tous les droits ci-dessous.");
    case "keys-invalid":
      return tr('keys.json must look like { "appKey": "arc_k1_…", "userKey": "arc_u1_…" }.', 'keys.json doit ressembler à { "appKey": "arc_k1_…", "userKey": "arc_u1_…" }.');
    default:
      return undefined;
  }
};

const Menu = ({ children }: { children: string }) => <b class="fs-menu">{children}</b>;

export function SetupPage({ state }: { state: FlareState }) {
  const { toast } = useNav();
  const [busy, setBusy] = useState(false);
  const kind = state.setup === "ok" ? "keys-missing" : state.setup;
  const problemStep = PROBLEM_STEP[kind];
  const detail = txt(state.setupDetail) || fallbackDetail(state);
  const missing = new Set(state.missingScopes ?? []);

  const openKeys = () => {
    setBusy(true);
    flareRequest("open-keys")
      .then(
        () => toast(tr("keys.json is open in Notepad on the PC", "keys.json est ouvert dans le Bloc-notes du PC")),
        (err: Error) => toast(err.message, "error"),
      )
      .finally(() => setBusy(false));
  };

  const step = (n: number, title: string, body: ComponentChildren) => (
    <section class={`fs-card fs-step${problemStep === n ? " problem" : ""}`}>
      <header class="fs-step-head">
        <i class="fs-step-n">{n}</i>
        <h3>{title}</h3>
      </header>
      {body}
    </section>
  );

  return (
    <div class="fs-setup">
      <div class="fs-setup-intro">
        <h2 class="fs-title">{TITLES[kind]()}</h2>
        <p>
          {tr(
            "FlareSync shows your ArcTracker account here. It needs two keys of your own: an app you register on ArcTracker, and your personal key. Both stay on your PC and never reach the Xeneon.",
            "FlareSync affiche ici ton compte ArcTracker. Il lui faut deux clés à toi : une app que tu enregistres sur ArcTracker, et ta clé personnelle. Les deux restent sur ton PC et n'arrivent jamais sur le Xeneon.",
          )}
        </p>
        {kind !== "keys-missing" || state.setupDetail ? (
          <p class="fs-problem" role="alert">
            {detail}
          </p>
        ) : null}
      </div>

      <div class="fs-steps">
        {step(
          1,
          tr("Register your app", "Enregistre ton app"),
          <>
            <p>
              {tr("On arctracker.io, open ", "Sur arctracker.io, ouvre ")}
              <Menu>Developer apps</Menu> → <Menu>Register app</Menu>.
            </p>
            <p class="fs-soft">
              {tr(
                "Give it a name (FlareSync), a description, the data usage (read my account to show it on my Xeneon) and your contact email. It is active at once.",
                "Donne-lui un nom (FlareSync), une description, l'usage des données (lire mon compte pour l'afficher sur mon Xeneon) et ton e-mail de contact. Elle est active tout de suite.",
              )}
            </p>
            <p>
              {tr("Copy its app key: ", "Copie sa clé d'app : ")}
              <code>arc_k1_…</code>
            </p>
          </>,
        )}
        {step(
          2,
          tr("Create your personal key", "Crée ta clé personnelle"),
          <>
            <p>
              <Menu>Settings</Menu> → <Menu>Developer access</Menu> → <Menu>Create an API key</Menu>
              {tr(", with these scopes:", ", avec ces droits :")}
            </p>
            <ul class="fs-scopes">
              {SCOPES.map((sc) => (
                <li key={sc} class={missing.has(sc) ? "missing" : ""}>
                  {sc}
                </li>
              ))}
            </ul>
            <p>
              {tr("Copy the key: ", "Copie la clé : ")}
              <code>arc_u1_…</code>
            </p>
          </>,
        )}
        {step(
          3,
          tr("Give them to FlareSync", "Donne-les à FlareSync"),
          <>
            <p>
              {tr(
                "The button opens keys.json in Notepad on the PC. Paste each key between its quotes (appKey, userKey) and save: FlareSync checks them at once.",
                "Le bouton ouvre keys.json dans le Bloc-notes du PC. Colle chaque clé entre ses guillemets (appKey, userKey) et enregistre : FlareSync les vérifie tout de suite.",
              )}
            </p>
            <button class="fs-cta" disabled={busy} onClick={openKeys}>
              {tr("Enter my keys", "Saisir mes clés")}
            </button>
          </>,
        )}
      </div>
    </div>
  );
}
