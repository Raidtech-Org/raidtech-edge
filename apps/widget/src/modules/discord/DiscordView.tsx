import { useEffect, useRef, useState } from "preact/hooks";
import type { DiscordNotification, DiscordState } from "@raidtech/protocol";
import { loadPref, savePref } from "../../hooks.ts";
import { HUB_HTTP } from "../../hub.ts";
import { ChannelsIcon, ChatIcon, HeadphonesIcon, HeadsetIcon, PeopleIcon } from "../../icons.tsx";
import { CallTimer, CallView, ControlColumn } from "./call.tsx";
import { ChannelsView, FAVORITES, useGuilds } from "./channels.tsx";
import { CallBanner, InboxButton, InboxSheet, MissingScopesBar, Popups, SoundboardSheet } from "./extras.tsx";
import { AudioSheet, Chat, FavoriteButton, useDiscordCall } from "./parts.tsx";
import { dismissPopup, useDiscord, usePlaces } from "./store.ts";
import "./discord.css";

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

function NotReady({ state }: { state: DiscordState }) {
  const call = useDiscordCall();
  const [busy, setBusy] = useState(false);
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
        <Message title="Autorise Raidtech Edge" text={state.message ?? "Discord va te demander d'accepter l'accès à ta voix et au chat des salons."}>
          <button
            class="dc-cta"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              call("authorize")
                .catch(() => {})
                .finally(() => setBusy(false));
            }}
          >
            Autoriser dans Discord
          </button>
        </Message>
      );
    case "authorizing":
      return <Message title="Regarde Discord" text="Accepte la demande d'autorisation dans la fenêtre Discord." />;
    default:
      return <div class="empty">Connexion à Discord…</div>;
  }
}

/** True when the module is wide enough for a separate chat card. */
function useWide(min = 1300) {
  const ref = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWide(e!.contentRect.width >= min));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, wide] as const;
}

type Sheet = { kind: "audio" } | { kind: "inbox" } | { kind: "sounds" } | null;
type Tab = "call" | "channels" | "chat";

const STREAMER = "discord.streamer";

/**
 * Touch-first layout (inspired by Flow / Sidekick for Discord): a column of big keys,
 * a main card (call or channels), and a chat card. Discord colors, floating rounded cards.
 */
function Ready({ state }: { state: DiscordState }) {
  const { messages, notifications, popups } = useDiscord();
  const call = useDiscordCall();
  const [streamer, setStreamer] = useState(() => loadPref(STREAMER, false));
  const ch = state.channel;
  const places = usePlaces(ch?.id);
  const guilds = useGuilds();
  const [selected, setSelected] = useState<string>(() => ch?.guildId ?? FAVORITES);
  const [tab, setTab] = useState<Tab>(() => (ch ? "call" : "channels"));
  const [sheet, setSheet] = useState<Sheet>(null);

  // Joining or leaving (here or in Discord): show the call, or the channels to pick one.
  useEffect(() => {
    setTab(ch ? "call" : "channels");
    if (ch?.guildId) setSelected(ch.guildId);
  }, [ch?.id]);

  const [root, wide] = useWide();
  const close = () => setSheet(null);
  const openAudio = () => setSheet({ kind: "audio" });
  const hasChat = !!state.chat;
  /** Chat taking the whole module (next to the keys). */
  const [bigChat, setBigChat] = useState(false);
  const showBig = bigChat && hasChat;
  const toggleBig = () => setBigChat((v) => !v);
  // Wide Edge layouts give the chat its own card; smaller ones get a "Chat" tab instead.
  const chatCard = hasChat && wide;
  const mainTab: Tab = tab === "chat" && (!hasChat || chatCard) ? (ch ? "call" : "channels") : tab;

  /** A DM or mention: read that conversation in the chat card. */
  const openNotification = (n: DiscordNotification) => {
    dismissPopup(n.id);
    setSheet(null);
    call("chat", { channelId: n.channelId, name: n.direct ? n.title : undefined }, 10_000).then(() => setTab("chat"), () => {});
  };

  return (
    <div class={`discord${chatCard && !showBig ? " has-chat" : ""}${streamer ? " streamer" : ""}`} data-tab={mainTab} ref={root}>
      <ControlColumn state={state} onSettings={openAudio} onSounds={() => setSheet({ kind: "sounds" })} />

      {showBig && (
        <section class="dc-card dc-chatcard big">
          <Chat state={state} messages={messages} big onBig={toggleBig} />
          <CallBanner state={state} />
          <Popups popups={popups} onOpen={openNotification} />
        </section>
      )}

      <section class="dc-card dc-main" hidden={showBig}>
        {state.missingScopes && <MissingScopesBar />}
        <header class="dc-head">
          {ch ? (
            <>
              {ch.guildIcon ? <img class="dc-gicon small" src={HUB_HTTP + ch.guildIcon} alt="" draggable={false} /> : <HeadphonesIcon />}
              <span class="dc-head-title">
                <strong>{ch.name}</strong>
                {ch.guild && <small>{ch.guild}</small>}
              </span>
              <FavoriteButton channelId={ch.id} favorite={state.favorites.includes(ch.id)} />
            </>
          ) : (
            <span class="dc-head-title">
              <strong>Pas dans un salon vocal</strong>
              <small>Choisis un salon pour le rejoindre</small>
            </span>
          )}
          <span class="dc-head-spacer" />
          {ch && <CallTimer since={ch.since} />}
          <div class="dc-seg" role="tablist">
            <button role="tab" aria-selected={mainTab === "call"} class={mainTab === "call" ? "on" : ""} onClick={() => setTab("call")}>
              <PeopleIcon />
              <span>Appel</span>
            </button>
            <button role="tab" aria-selected={mainTab === "channels"} class={mainTab === "channels" ? "on" : ""} onClick={() => setTab("channels")}>
              <ChannelsIcon />
              <span>Salons</span>
            </button>
            {hasChat && !chatCard && (
              <button role="tab" aria-selected={mainTab === "chat"} class={mainTab === "chat" ? "on" : ""} onClick={() => setTab("chat")}>
                <ChatIcon />
                <span>Chat</span>
              </button>
            )}
          </div>
          <InboxButton unread={state.unread} onClick={() => setSheet({ kind: "inbox" })} />
        </header>

        <div class="dc-main-body">
          {mainTab === "channels" || (mainTab === "call" && !ch) ? (
            <ChannelsView
              state={state}
              guilds={guilds}
              selected={selected}
              onSelect={setSelected}
              places={places}
              onJoined={() => setTab("call")}
              onReadText={() => setTab("chat")}
            />
          ) : mainTab === "call" ? (
            <CallView state={state} onSelf={openAudio} />
          ) : (
            <Chat state={state} messages={messages} onBig={toggleBig} />
          )}
        </div>

        {!showBig && <CallBanner state={state} />}
        {!showBig && <Popups popups={popups} onOpen={openNotification} />}
      </section>

      {chatCard && !showBig && (
        <section class="dc-card dc-chatcard">
          <Chat state={state} messages={messages} onBig={toggleBig} />
        </section>
      )}

      {sheet?.kind === "audio" && (
        <AudioSheet
          state={state}
          onClose={close}
          streamer={streamer}
          onStreamer={(v) => {
            setStreamer(v);
            savePref(STREAMER, v);
          }}
        />
      )}
      {sheet?.kind === "inbox" && <InboxSheet notifications={notifications} onOpen={openNotification} onClose={close} />}
      {sheet?.kind === "sounds" && <SoundboardSheet onClose={close} />}
    </div>
  );
}

export function DiscordView() {
  const { state } = useDiscord();
  if (!state) return <div class="empty">Connexion à Discord…</div>;
  return state.status === "ready" ? <Ready state={state} /> : <NotReady state={state} />;
}
