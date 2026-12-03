import { useEffect, useRef, useState } from "preact/hooks";
import type { DiscordNotification, DiscordState } from "@raidtech/protocol";
import { loadPref, savePref, useCompact } from "../../hooks.ts";
import { HUB_HTTP } from "../../hub.ts";
import { ChannelsIcon, ChatIcon, DiscordIcon, HeadphonesIcon, PeopleIcon } from "../../icons.tsx";
import { CallTimer, CallView, ControlColumn } from "./call.tsx";
import { ChannelsView, FAVORITES, MembersSheet, useGuilds } from "./channels.tsx";
import { CallBanner, InboxButton, InboxSheet, MissingScopesBar, Popups, SoundboardSheet } from "./extras.tsx";
import { AudioSheet, Chat, FavoriteButton, SCALES, useDiscordCall } from "./parts.tsx";
import { dismissPopup, useDiscord, usePlaces } from "./store.ts";
import { reactiveClasses, useAnimations, useReactive, useTheme } from "./themes.ts";
import "./discord.css";

function Message({ title, text, children }: { title: string; text?: string; children?: preact.ComponentChildren }) {
  return (
    <div class="hub-missing dc-message">
      <span class="hub-missing-icon">
        <DiscordIcon />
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

/** True when the module is wide enough for a separate chat card (in zoomed CSS pixels). */
function useWide(min: number, scale: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // offsetWidth is in the element's own (zoomed) pixels, whatever the browser's ResizeObserver does.
    const check = () => setWide(el.offsetWidth >= min);
    const ro = new ResizeObserver(check);
    ro.observe(el);
    check();
    return () => ro.disconnect();
  }, [scale]);
  return [ref, wide] as const;
}

type Sheet = { kind: "audio" } | { kind: "inbox" } | { kind: "sounds" } | { kind: "members"; channelId: string } | null;
type Tab = "call" | "channels" | "chat";

const STREAMER = "discord.streamer";
const SCALE = "discord.scale";
const DEFAULT_SCALE = 1.25;

/**
 * Touch-first layout (inspired by Flow / Sidekick for Discord): a column of big keys,
 * a main card (call or channels), and a chat card. Discord colors, floating rounded cards.
 */
function Ready({ state }: { state: DiscordState }) {
  const { messages, notifications, popups } = useDiscord();
  const call = useDiscordCall();
  const [streamer, setStreamer] = useState(() => loadPref(STREAMER, false));
  const [compact] = useCompact();
  const [theme] = useTheme();
  const [reactive] = useReactive();
  const [animations] = useAnimations();
  const [scale, setScale] = useState(() => {
    const v = loadPref<number>(SCALE, DEFAULT_SCALE);
    return SCALES.some(([s]) => s === v) ? v : DEFAULT_SCALE;
  });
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

  const [root, wide] = useWide(1300, scale);
  const close = () => setSheet(null);
  const openAudio = () => setSheet({ kind: "audio" });
  const openMembers = (channelId: string) => setSheet({ kind: "members", channelId });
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
    <div
      class={`discord${chatCard && !showBig ? " has-chat" : ""}${streamer ? " streamer" : ""}${compact ? " compact" : ""}${animations ? "" : " calm"}${reactive ? ` ${reactiveClasses(state)}` : ""}`}
      data-tab={mainTab}
      data-theme={theme}
      ref={root}
      style={scale !== 1 ? { zoom: scale } : undefined}
    >
      <ControlColumn state={state} onSettings={openAudio} onSounds={() => setSheet({ kind: "sounds" })} />

      {showBig && (
        <section class="dc-card dc-chatcard big">
          <Chat state={state} messages={messages} big onBig={toggleBig} onMembers={openMembers} />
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
          {ch && (
            <span class="dc-count" aria-label={`${ch.users.length} dans le salon`}>
              <PeopleIcon />
              {ch.users.length}
            </span>
          )}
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
              onMembers={openMembers}
            />
          ) : mainTab === "call" ? (
            <CallView state={state} onSelf={openAudio} />
          ) : (
            <Chat state={state} messages={messages} onBig={toggleBig} onMembers={openMembers} />
          )}
        </div>

        {!showBig && <CallBanner state={state} />}
        {!showBig && <Popups popups={popups} onOpen={openNotification} />}
      </section>

      {chatCard && !showBig && (
        <section class="dc-card dc-chatcard">
          <Chat state={state} messages={messages} onBig={toggleBig} onMembers={openMembers} />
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
          scale={scale}
          onScale={(v) => {
            setScale(v);
            savePref(SCALE, v);
          }}
        />
      )}
      {sheet?.kind === "inbox" && <InboxSheet notifications={notifications} onOpen={openNotification} onClose={close} />}
      {sheet?.kind === "sounds" && <SoundboardSheet onClose={close} />}
      {sheet?.kind === "members" && <MembersSheet channelId={sheet.channelId} onClose={close} onJoined={() => setTab("call")} />}
    </div>
  );
}

export function DiscordView() {
  const { state } = useDiscord();
  if (!state) return <div class="empty">Connexion à Discord…</div>;
  return state.status === "ready" ? <Ready state={state} /> : <NotReady state={state} />;
}
