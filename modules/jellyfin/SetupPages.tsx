// Before the first film: which server, then Quick Connect's code (no password is ever typed on the Xeneon). And the
// settings.
import { useEffect, useState } from "preact/hooks";
import { tr } from "../../apps/widget/src/i18n.ts";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { jfAct } from "./store.ts";
import type { JfSettings, JfState } from "./types.ts";

export const credit = () =>
  tr("EdgeFin, an unofficial Edge for Jellyfin, not affiliated with the Jellyfin project", "EdgeFin, Edge non officiel pour Jellyfin, sans lien avec le projet Jellyfin");

export function ServerPage({ s }: { s: JfState }) {
  const { toast } = useNav();
  const [address, setAddress] = useState("");
  const [looking, setLooking] = useState(false);
  const [busy, setBusy] = useState(false);
  const look = () => {
    setLooking(true);
    jfAct("discover")
      .catch((e: Error) => toast(e.message, "error"))
      .finally(() => setLooking(false));
  };
  useEffect(look, []);
  const connect = (a: string) => {
    if (!a.trim() || busy) return;
    setBusy(true);
    jfAct("server", { address: a })
      .catch((e: Error) => toast(e.message, "error"))
      .finally(() => setBusy(false));
  };
  return (
    <div class="jf-setup">
      <section class="jf-setup-text">
        <h1>{tr("Connect your Jellyfin server", "Connecte ton serveur Jellyfin")}</h1>
        <p>{tr("Pick what to watch on the Xeneon, play it on any screen, and keep the remote under your fingers.", "Choisis quoi regarder sur le Xeneon, lance-le sur n'importe quel écran, et garde la télécommande sous les doigts.")}</p>
        <p class="jf-soft">{credit()}</p>
      </section>
      <section class="jf-panel">
        <header class="jf-panel-head">
          <h2>{tr("On your network", "Sur ton réseau")}</h2>
          <button class="jf-btn" disabled={looking} onClick={look}>
            {looking ? tr("Searching…", "Recherche…") : tr("Search again", "Chercher encore")}
          </button>
        </header>
        <div class="jf-servers">
          {s.found.map((f) => (
            <button key={f.url} class="jf-server" disabled={busy} onClick={() => connect(f.url)}>
              <strong>{f.name}</strong>
              <small>{f.url}</small>
            </button>
          ))}
          {!s.found.length && !looking && <p class="jf-soft">{tr("No server answered: type its address below", "Aucun serveur n'a répondu : tape son adresse ci-dessous")}</p>}
        </div>
        <form
          class="jf-address"
          onSubmit={(e) => {
            e.preventDefault();
            connect(address);
          }}
        >
          <input
            type="text"
            inputMode="url"
            autocomplete="off"
            spellcheck={false}
            value={address}
            placeholder={tr("192.168.1.20 or jellyfin.example.com", "192.168.1.20 ou jellyfin.exemple.fr")}
            aria-label={tr("Server address", "Adresse du serveur")}
            onInput={(e) => setAddress(e.currentTarget.value)}
          />
          <button class="jf-btn primary" type="submit" disabled={busy || !address.trim()}>
            {busy ? tr("Connecting…", "Connexion…") : tr("Connect", "Connecter")}
          </button>
        </form>
      </section>
    </div>
  );
}

export function LinkPage({ s }: { s: JfState }) {
  const { toast } = useNav();
  const [busy, setBusy] = useState(false);
  const run = (action: string, payload?: unknown) => {
    setBusy(true);
    jfAct(action, payload)
      .catch((e: Error) => toast(e.message, "error"))
      .finally(() => setBusy(false));
  };
  useEffect(() => run("link"), []);
  return (
    <div class="jf-setup">
      <section class="jf-setup-text">
        <h1>{tr("Sign in with Quick Connect", "Connecte-toi avec Quick Connect")}</h1>
        <ol class="jf-steps">
          <li>{tr("Open Jellyfin where you are already signed in: phone, browser…", "Ouvre Jellyfin là où tu es déjà connecté : téléphone, navigateur…")}</li>
          <li>
            {tr("Tap your profile, then ", "Touche ton profil, puis ")}
            <b>Quick Connect</b>
          </li>
          <li>{tr("Type this code", "Tape ce code")}</li>
        </ol>
        <p class="jf-soft">{tr("No password goes through the Xeneon", "Aucun mot de passe ne passe par le Xeneon")}</p>
      </section>
      <section class="jf-panel jf-code-panel">
        <small>
          {s.server?.name} · {s.server?.url}
        </small>
        {s.quick ? (
          <strong class="jf-code" aria-label={tr(`Code ${s.quick.code}`, `Code ${s.quick.code}`)}>
            {s.quick.code.slice(0, 3)} {s.quick.code.slice(3)}
          </strong>
        ) : (
          <p class={s.error ? "jf-problem" : "jf-soft"} role={s.error ? "alert" : undefined}>
            {s.error ?? (busy ? tr("Asking for a code…", "Demande d'un code…") : tr("The code has expired", "Le code a expiré"))}
          </p>
        )}
        <div class="jf-actions">
          {!s.quick && (
            <button class="jf-btn primary" disabled={busy} onClick={() => run("link")}>
              {tr("New code", "Nouveau code")}
            </button>
          )}
          <button class="jf-btn" disabled={busy} onClick={() => run("sign-out", { server: true })}>
            {tr("Another server", "Un autre serveur")}
          </button>
        </div>
      </section>
    </div>
  );
}

function Toggle({ on, label, hint, onChange }: { on: boolean; label: string; hint: string; onChange(v: boolean): void }) {
  return (
    <div class="jf-setting">
      <span>
        <strong>{label}</strong>
        <small>{hint}</small>
      </span>
      <button class={`jf-switch${on ? " on" : ""}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
        <i />
      </button>
    </div>
  );
}

export function SettingsPage({ s }: { s: JfState }) {
  const { toast } = useNav();
  const [sure, setSure] = useState(false);
  const set = (patch: Partial<JfSettings>) => void jfAct("settings", patch).catch((e: Error) => toast(e.message, "error"));
  return (
    <div class="jf-setup top">
      <section class="jf-panel">
        <h2>{tr("While watching", "Pendant la lecture")}</h2>
        <Toggle on={s.settings.island} label="Edge Island" hint={tr("What is playing, over the other views", "Ce qui est en lecture, par-dessus les autres vues")} onChange={(island) => set({ island })} />
        <Toggle
          on={s.settings.skip}
          label={tr("Skip buttons", "Boutons pour passer")}
          hint={tr("For the intro, recap and credits, when your server knows them", "Pour le générique, le résumé et la fin, quand ton serveur les connaît")}
          onChange={(skip) => set({ skip })}
        />
      </section>
      <section class="jf-panel">
        <h2>{tr("Account", "Compte")}</h2>
        <div class="jf-setting">
          <span>
            <strong>{s.user}</strong>
            <small>
              {s.server?.name} · {s.server?.url} · Jellyfin {s.server?.version}
            </small>
          </span>
          <button class={`jf-btn${sure ? " danger" : ""}`} onClick={() => (sure ? void jfAct("sign-out").catch((e: Error) => toast(e.message, "error")) : setSure(true))} onBlur={() => setSure(false)}>
            {sure ? tr("Tap again to sign out", "Touche encore pour te déconnecter") : tr("Sign out", "Se déconnecter")}
          </button>
        </div>
        <p class="jf-soft">{credit()}</p>
      </section>
    </div>
  );
}
