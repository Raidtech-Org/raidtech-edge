import { useEffect, useRef, useState } from "preact/hooks";
import type { DiscordNotification, DiscordState } from "@raidtech/protocol";
import { loadPref, savePref, useCompact, useSharedPref } from "../../hooks.ts";
import { HUB_HTTP } from "../../hub.ts";
import { tr } from "../../i18n.ts";
import { ChannelsIcon, ChatIcon, CompactIcon, DiscordIcon, HeadphonesIcon, PeopleIcon } from "../../icons.tsx";
import { CallTimer, CallView, ControlColumn } from "./call.tsx";
import { ChannelsView, FAVORITES, MembersSheet, useGuilds } from "./channels.tsx";
import { useIslandDodge } from "./dodge.ts";
import { CallBanner, InboxButton, InboxSheet, MissingScopesBar, Popups, SoundboardSheet } from "./extras.tsx";
import { AudioSheet, Chat, FavoriteButton, SCALES, useDiscordCall } from "./parts.tsx";
import { ProfilesSheet } from "./profiles.tsx";
import { QuickSheet } from "./quick.tsx";
import { StreamsButton } from "./streams.tsx";
import { STREAMER, dismissPopup, markSeen, takeOpenRequest, useDiscord, usePlaces } from "./store.ts";
import { reactiveClasses, useCalm, useReactive, useTheme } from "./themes.ts";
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
        <Message title={tr("Discord is not set up yet", "Discord n'est pas encore configuré")} text={state.message}>
          <ol class="dc-steps">
            <li>
              {tr("Create an application on ", "Crée une application sur ")}
              <code>discord.com/developers</code>
            </li>
            <li>
              {tr("Add ", "Ajoute ")}
              <code>http://localhost</code>
              {tr(" in OAuth2 › Redirects", " dans OAuth2 › Redirects")}
            </li>
            <li>
              {tr("Right-click the hub icon › ", "Clic droit sur l'icône du hub › ")}
              <strong>{tr("Discord settings…", "Configurer Discord…")}</strong>
              {tr(" and paste the ID and secret", " et colle l'ID et le secret")}
            </li>
          </ol>
        </Message>
      );
    case "offline":
      return (
        <Message
          title={tr("Discord is not running", "Discord n'est pas lancé")}
          text={tr("Open the Discord app on the PC: it connects by itself.", "Ouvre l'application Discord sur le PC : la connexion se fait toute seule.")}
        />
      );
    case "error":
      return <Message title={tr("Problem with Discord", "Problème avec Discord")} text={state.message} />;
    case "unauthorized":
      return (
        <Message
          title={tr("Authorize Raidtech Edge", "Autorise Raidtech Edge")}
          text={
            state.message ??
            tr("Discord will ask you to allow access to your voice and to channel chats.", "Discord va te demander d'accepter l'accès à ta voix et au chat des salons.")
          }
        >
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
            {tr("Authorize in Discord", "Autoriser dans Discord")}
          </button>
        </Message>
      );
    case "authorizing":
      return (
        <Message
          title={tr("Look at Discord", "Regarde Discord")}
          text={tr("Accept the authorization request in the Discord window.", "Accepte la demande d'autorisation dans la fenêtre Discord.")}
        />
      );
    default:
      return <div class="empty">{tr("Connecting to Discord…", "Connexion à Discord…")}</div>;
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

type Sheet = { kind: "audio" } | { kind: "inbox" } | { kind: "sounds" } | { kind: "quick" } | { kind: "profiles" } | { kind: "members"; channelId: string } | null;
type Tab = "call" | "channels" | "chat";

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
  const calm = useCalm();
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
  useIslandDodge(root);
  const close = () => setSheet(null);
  const openAudio = () => setSheet({ kind: "audio" });
  const openQuick = () => setSheet({ kind: "quick" });
  const openProfiles = () => setSheet({ kind: "profiles" });
  const openMembers = (channelId: string) => setSheet({ kind: "members", channelId });
  const hasChat = !!state.chat;
  /** Chat taking the whole module (next to the keys). */
  const [bigChat, setBigChat] = useState(false);
  const showBig = bigChat && hasChat;
  const toggleBig = () => setBigChat((v) => !v);
  // Wide Edge layouts give the chat its own card; smaller ones get a "Chat" tab instead.
  // Hidden by the user, it is that tab too, and the call takes the room.
  const [chatHidden, setChatHidden] = useSharedPref("discord.chatHidden", false);
  const chatCard = hasChat && wide && !chatHidden;
  /** Shown again by hand: the card slides in (not each time the view opens). */
  const [slideIn, setSlideIn] = useState(false);
  const toggleCard = () => {
    setSlideIn(chatHidden);
    // The tab it was read in goes away with it: back to the call, where the card sits beside.
    if (chatHidden && tab === "chat") setTab(ch ? "call" : "channels");
    setChatHidden(!chatHidden);
  };
  const mainTab: Tab = tab === "chat" && (!hasChat || chatCard) ? (ch ? "call" : "channels") : tab;

  // The conversation shown in a chat (card, big chat or tab) is read: clear its notifications,
  // also those arriving while it stays on screen.
  const shownChat = hasChat && (chatCard || showBig || mainTab === "chat") ? state.chat!.id : undefined;
  useEffect(() => {
    if (shownChat) markSeen(shownChat);
  }, [shownChat, notifications, popups]);

  /** A DM or mention: read that conversation in the chat card. */
  const openNotification = (n: DiscordNotification) => {
    dismissPopup(n.id);
    setSheet(null);
    if (n.kind === "voice") {
      // Who is where, with Join next to them.
      setBigChat(false);
      setSelected(FAVORITES);
      setTab("channels");
      return;
    }
    call("chat", { channelId: n.channelId, name: n.direct ? n.title : undefined }, 10_000).then(() => setTab("chat"), () => {});
  };

  // Tapped in the island on another module.
  useEffect(() => {
    const n = takeOpenRequest();
    if (n) openNotification(n);
  }, []);

  return (
    <div
      class={`discord${chatCard && !showBig ? " has-chat" : ""}${streamer ? " streamer" : ""}${compact ? " compact" : ""}${calm ? " calm" : ""}${reactive ? ` ${reactiveClasses(state)}` : ""}`}
      data-tab={mainTab}
      data-theme={theme}
      ref={root}
      style={scale !== 1 ? { zoom: scale, "--dc-zoom": scale } : undefined}
    >
      <ControlColumn state={state} onSettings={openAudio} onSounds={() => setSheet({ kind: "sounds" })} />

      {showBig && (
        <section class="dc-card dc-chatcard big">
          <Chat state={state} messages={messages} big onBig={toggleBig} onMembers={openMembers} onQuick={openQuick} />
          <CallBanner state={state} />
          <Popups popups={popups} onOpen={openNotification} />
        </section>
      )}

      {/* A private call is named after its people: streamer mode blurs that title too. */}
      <section class="dc-card dc-main" hidden={showBig} data-private={ch && !ch.guildId ? "" : undefined}>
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
              <strong>{tr("Not in a voice channel", "Pas dans un salon vocal")}</strong>
              <small>{tr("Pick a channel to join it", "Choisis un salon pour le rejoindre")}</small>
            </span>
          )}
          <span class="dc-head-spacer" />
          {ch && (
            <span class="dc-count" aria-label={tr(`${ch.users.length} in the channel`, `${ch.users.length} dans le salon`)}>
              <PeopleIcon />
              {ch.users.length}
            </span>
          )}
          {ch && <CallTimer since={ch.since} />}
          <div class="dc-seg" role="tablist">
            <button role="tab" aria-selected={mainTab === "call"} class={mainTab === "call" ? "on" : ""} onClick={() => setTab("call")}>
              <PeopleIcon />
              <span>{tr("Call", "Appel")}</span>
            </button>
            <button role="tab" aria-selected={mainTab === "channels"} class={mainTab === "channels" ? "on" : ""} onClick={() => setTab("channels")}>
              <ChannelsIcon />
              <span>{tr("Channels", "Salons")}</span>
            </button>
            {hasChat && !chatCard && (
              <button role="tab" aria-selected={mainTab === "chat"} class={mainTab === "chat" ? "on" : ""} onClick={() => setTab("chat")}>
                <ChatIcon />
                <span>Chat</span>
              </button>
            )}
          </div>
          {ch && <StreamsButton channelId={ch.id} />}
          <InboxButton unread={state.unread} onClick={() => setSheet({ kind: "inbox" })} />
          {hasChat && wide && chatHidden && (
            <button class="dc-head-btn dc-chat-fold" onClick={toggleCard} aria-label={tr("Show the chat", "Afficher le chat")}>
              <CompactIcon collapsed />
            </button>
          )}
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
            <CallView state={state} onSelf={openAudio} onProfiles={openProfiles} />
          ) : (
            <Chat state={state} messages={messages} onBig={toggleBig} onMembers={openMembers} onQuick={openQuick} />
          )}
        </div>

        {!showBig && <CallBanner state={state} />}
        {!showBig && <Popups popups={popups} onOpen={openNotification} />}
      </section>

      {chatCard && !showBig && (
        <section class={`dc-card dc-chatcard${slideIn ? " slide-in" : ""}`}>
          <Chat state={state} messages={messages} onBig={toggleBig} onMembers={openMembers} onQuick={openQuick} onHide={toggleCard} />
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
          onProfiles={openProfiles}
        />
      )}
      {sheet?.kind === "inbox" && <InboxSheet notifications={notifications} onOpen={openNotification} onClose={close} />}
      {sheet?.kind === "sounds" && <SoundboardSheet onClose={close} />}
      {sheet?.kind === "quick" && <QuickSheet onClose={close} />}
      {sheet?.kind === "profiles" && <ProfilesSheet state={state} onClose={close} />}
      {sheet?.kind === "members" && <MembersSheet channelId={sheet.channelId} onClose={close} onJoined={() => setTab("call")} />}
    </div>
  );
}

export function DiscordView() {
  const { state } = useDiscord();
  if (!state) return <div class="empty">{tr("Connecting to Discord…", "Connexion à Discord…")}</div>;
  return state.status === "ready" ? <Ready state={state} /> : <NotReady state={state} />;
}
