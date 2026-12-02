import { useEffect, useState } from "preact/hooks";
import { DISCORD_ID, type DiscordState, type DiscordVoiceUser } from "@raidtech/protocol";
import { useHubStatus } from "../../hooks.ts";
import { HUB_HTTP, hub } from "../../hub.ts";
import { HeadphonesIcon, HeadsetIcon, MicIcon } from "../../icons.tsx";
import { useNav } from "../../shell/nav.ts";

export function useDiscordState() {
  const status = useHubStatus();
  const [state, setState] = useState<DiscordState>();
  useEffect(() => {
    if (status !== "online") return;
    const off = hub.on<DiscordState>(DISCORD_ID, "state", setState);
    hub.request<DiscordState>(DISCORD_ID, "state").then(setState, () => {});
    return off;
  }, [status]);
  return state;
}

function Avatar({ src, name }: { src?: string; name: string }) {
  return src ? (
    <img class="dc-avatar" src={HUB_HTTP + src} alt="" draggable={false} />
  ) : (
    <span class="dc-avatar dc-avatar-letter">{name.slice(0, 1).toUpperCase()}</span>
  );
}

function Member({ user }: { user: DiscordVoiceUser }) {
  return (
    <div class={`dc-member${user.speaking ? " speaking" : ""}`}>
      <div class="dc-member-pic">
        <Avatar src={user.avatar} name={user.name} />
        {(user.mute || user.deaf) && (
          <span class="dc-badge">{user.deaf ? <HeadphonesIcon off /> : <MicIcon off />}</span>
        )}
      </div>
      <span class="dc-member-name">{user.name}</span>
    </div>
  );
}

function Message({ title, text, children }: { title: string; text?: string; children?: preact.ComponentChildren }) {
  return (
    <div class="hub-missing dc-message">
      <span class="hub-missing-icon">
        <HeadsetIcon />
      </span>
      <strong>{title}</strong>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}

export function DiscordView() {
  const state = useDiscordState();
  const { toast } = useNav();
  const [busy, setBusy] = useState(false);

  const call = (action: string) => {
    setBusy(true);
    hub
      .request(DISCORD_ID, action)
      .catch((e: Error) => toast(e.message, "error"))
      .finally(() => setBusy(false));
  };

  if (!state || state.status === "connecting") return <div class="empty">Connexion à Discord…</div>;

  switch (state.status) {
    case "unconfigured":
      return (
        <Message title="Discord n'est pas encore configuré" text={state.message}>
          <ol class="dc-steps">
            <li>
              Crée une application sur <code>discord.com/developers</code>
            </li>
            <li>
              Ajoute <code>http://localhost</code> dans OAuth2 › Redirects
            </li>
            <li>
              Clic droit sur l'icône du hub › <strong>Configurer Discord…</strong> et colle l'ID et le secret
            </li>
          </ol>
        </Message>
      );
    case "offline":
      return <Message title="Discord n'est pas lancé" text="Ouvre l'application Discord sur le PC : la connexion se fait toute seule." />;
    case "error":
      return <Message title="Problème avec Discord" text={state.message} />;
    case "unauthorized":
      return (
        <Message title="Autorise Raidtech Edge" text={state.message ?? "Discord va te demander d'accepter l'accès à ta voix."}>
          <button class="dc-cta" disabled={busy} onClick={() => call("authorize")}>
            Autoriser dans Discord
          </button>
        </Message>
      );
    case "authorizing":
      return <Message title="Regarde Discord" text="Accepte la demande d'autorisation dans la fenêtre Discord." />;
  }

  const ch = state.channel;
  return (
    <div class="discord">
      <section class="dc-channel">
        {ch ? (
          <>
            <header class="dc-header">
              <strong>{ch.name}</strong>
              {ch.guild && <span>{ch.guild}</span>}
            </header>
            <div class="dc-members">
              {ch.users.map((u) => (
                <Member key={u.id} user={u} />
              ))}
            </div>
          </>
        ) : (
          <div class="empty">
            Pas dans un salon vocal
            {state.user ? ` · ${state.user.name}` : ""}
          </div>
        )}
      </section>
      <div class="dc-controls">
        <button class={`dc-toggle${state.mute ? " on" : ""}`} onClick={() => call("mute")} aria-pressed={state.mute}>
          <MicIcon off={state.mute} />
          <span>{state.mute ? "Micro coupé" : "Micro"}</span>
        </button>
        <button class={`dc-toggle${state.deaf ? " on" : ""}`} onClick={() => call("deafen")} aria-pressed={state.deaf}>
          <HeadphonesIcon off={state.deaf} />
          <span>{state.deaf ? "Son coupé" : "Son"}</span>
        </button>
      </div>
    </div>
  );
}
