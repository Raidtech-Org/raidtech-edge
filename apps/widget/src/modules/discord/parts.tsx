import { useEffect, useRef, useState } from "preact/hooks";
import {
  DISCORD_ID,
  type DiscordAttachment,
  type DiscordGuild,
  type DiscordGuildChannels,
  type DiscordMessage,
  type DiscordMiniUser,
  type DiscordState,
  type DiscordTextPart,
  type DiscordVoiceChannelInfo,
  type DiscordVoiceUser,
} from "@raidtech/protocol";
import { useSharedPref } from "../../hooks.ts";
import { HUB_HTTP, hub } from "../../hub.ts";
import { locale, tr } from "../../i18n.ts";
import { BackIcon, CloseIcon, CompactIcon, ExpandIcon, FileIcon, HashIcon, HeadphonesIcon, MicIcon, PeopleIcon, SendIcon, ShrinkIcon, StarIcon } from "../../icons.tsx";
import { formatParts, type Run } from "./format.ts";
import { useQuickReplies } from "./quick.tsx";
import { VOICE_ALERTS, useDms } from "./store.ts";
import { THEMES, useAnimations, useReactive, useTheme } from "./themes.ts";
import { useNav } from "../../shell/nav.ts";
import { Slider } from "../../shell/Slider.tsx";

/** Request with an error toast (rejects too, so callers can react). */
export function useDiscordCall() {
  const { toast } = useNav();
  return <T = unknown,>(action: string, payload?: unknown, timeoutMs?: number) =>
    hub.request<T>(DISCORD_ID, action, payload, timeoutMs).catch((e: Error) => {
      toast(e.message, "error");
      throw e;
    });
}

const ignore = () => {};

/** Interface sizes offered in the settings (CSS zoom of the whole module). */
export const SCALES = [
  [1, "Normal", "Normale"],
  [1.25, "Large", "Grande"],
  [1.5, "Extra large", "Très grande"],
] as const;

export function Avatar({ src, name, class: cls = "" }: { src?: string; name: string; class?: string }) {
  return src ? (
    <img class={`dc-avatar ${cls}`} src={HUB_HTTP + src} alt="" draggable={false} />
  ) : (
    <span class={`dc-avatar dc-avatar-letter ${cls}`}>{name.slice(0, 1).toUpperCase()}</span>
  );
}

function GuildIcon({ src, name }: { src?: string; name?: string }) {
  return src ? (
    <img class="dc-guild-icon" src={HUB_HTTP + src} alt="" draggable={false} loading="lazy" />
  ) : (
    <span class="dc-guild-icon dc-guild-letter">{(name ?? "?").slice(0, 2)}</span>
  );
}

export function Sheet(props: {
  title: string;
  onClose(): void;
  onBack?(): void;
  children: preact.ComponentChildren;
  wide?: boolean;
  /** Whole module (settings laid out in columns). */
  full?: boolean;
  /** Next to Close. */
  action?: preact.ComponentChildren;
}) {
  return (
    <div class="dc-sheet-backdrop" onClick={props.onClose}>
      <div class={`dc-sheet${props.wide ? " wide" : ""}${props.full ? " full" : ""}`} onClick={(e) => e.stopPropagation()}>
        <header class="dc-sheet-head">
          {props.onBack && (
            <button class="dc-icon-btn" onClick={props.onBack} aria-label={tr("Back", "Retour")}>
              <BackIcon />
            </button>
          )}
          <strong>{props.title}</strong>
          {props.action}
          <button class="dc-icon-btn" onClick={props.onClose} aria-label={tr("Close", "Fermer")}>
            <CloseIcon />
          </button>
        </header>
        <div class="dc-sheet-body">{props.children}</div>
      </div>
    </div>
  );
}

// --- participants & audio ------------------------------------------------------

function DevicePicker(props: { label: string; devices: { id: string; name: string }[]; value?: string; onPick(id: string): void }) {
  if (props.devices.length === 0) return null;
  return (
    <div class="dc-field">
      <span class="dc-field-label">{props.label}</span>
      <div class="dc-choices">
        {props.devices.map((d) => (
          <button key={d.id} class={`dc-choice${d.id === props.value ? " on" : ""}`} onClick={() => d.id !== props.value && props.onPick(d.id)}>
            {d.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function Switch(props: { label: string; hint?: string; on: boolean; onToggle(): void }) {
  return (
    <button class="dc-switch-row" role="switch" aria-checked={props.on} onClick={props.onToggle}>
      <span>
        <strong>{props.label}</strong>
        {props.hint && <small>{props.hint}</small>}
      </span>
      <span class={`dc-switch${props.on ? " on" : ""}`} />
    </button>
  );
}

/** Settings column: interface size, theme, reactive background, animations. */
function AppearanceColumn(props: { scale: number; onScale(v: number): void }) {
  const [theme, setTheme] = useTheme();
  const [reactive, setReactive] = useReactive();
  const [animations, setAnimations] = useAnimations();
  return (
    <section class="dc-settings-col">
      <h4 class="dc-cat">{tr("Appearance", "Apparence")}</h4>
      <div class="dc-themes" role="radiogroup" aria-label={tr("Theme", "Thème")}>
        {THEMES.map((t) => (
          <button
            key={t.id}
            role="radio"
            aria-checked={theme === t.id}
            class={`dc-theme${theme === t.id ? " on" : ""}`}
            onClick={() => setTheme(t.id)}
            style={{ "--s0": t.swatch[0], "--s1": t.swatch[1], "--s2": t.swatch[2] }}
          >
            <span class="dc-theme-swatch" />
            <span>{tr(t.label, t.labelFr)}</span>
          </button>
        ))}
      </div>
      <Switch
        label={tr("Reactive ambiance", "Ambiance réactive")}
        hint={tr(
          "The background moves when people speak, turns red when muted or deafened, pulses when someone calls you.",
          "Le fond s'anime quand on parle, devient rouge micro ou son coupé, pulse quand on t'appelle.",
        )}
        on={reactive}
        onToggle={() => setReactive(!reactive)}
      />
      <Switch label={tr("Animations", "Animations")} hint={tr("Turn off if the Xeneon lags.", "À couper si le Xeneon rame.")} on={animations} onToggle={() => setAnimations(!animations)} />
      <span class="dc-field-label">{tr("Interface size", "Taille de l'interface")}</span>
      <div class="dc-segmented" role="radiogroup" aria-label={tr("Interface size", "Taille de l'interface")}>
        {SCALES.map(([s, en, fr]) => (
          <button key={s} role="radio" aria-checked={props.scale === s} class={props.scale === s ? "on" : ""} onClick={() => props.onScale(s)}>
            {tr(en, fr)}
          </button>
        ))}
      </div>
    </section>
  );
}

export function AudioSheet(props: {
  state: DiscordState;
  onClose(): void;
  streamer: boolean;
  onStreamer(v: boolean): void;
  scale: number;
  onScale(v: number): void;
  onProfiles(): void;
}) {
  const { state, onClose, streamer, onStreamer } = props;
  const call = useDiscordCall();
  const [voiceAlerts, setVoiceAlerts] = useSharedPref(VOICE_ALERTS, true);
  return (
    <Sheet title={tr("Settings", "Réglages")} onClose={onClose} full>
      <div class="dc-settings">
      <section class="dc-settings-col">
      <h4 class="dc-cat">Volume</h4>
      <Slider
        variant="bar"
        label={tr("Mic", "Micro")}
        value={state.inputVolume}
        min={0}
        max={100}
        format={(v) => `${v} %`}
        onChange={(v) => call("audio", { inputVolume: v }).catch(ignore)}
      />
      <Slider
        variant="bar"
        label={tr("Sound", "Son")}
        value={state.outputVolume}
        min={0}
        max={200}
        snap={[100]}
        marks={[100]}
        format={(v) => `${v} %`}
        onChange={(v) => call("audio", { outputVolume: v }).catch(ignore)}
      />
      <div class="dc-segmented" role="radiogroup" aria-label={tr("Input mode", "Mode de saisie")}>
        {(
          [
            ["voice", tr("Voice activity", "Détection de la voix")],
            ["ptt", tr("Push to talk", "Appuyer pour parler")],
          ] as const
        ).map(([mode, label]) => (
          <button
            key={mode}
            role="radio"
            aria-checked={state.mode === mode}
            class={state.mode === mode ? "on" : ""}
            onClick={() => state.mode !== mode && call("audio", { mode }).catch(ignore)}
          >
            {label}
          </button>
        ))}
      </div>
      <button class="dc-chip" onClick={props.onProfiles}>
        {tr("Volume profiles…", "Profils de volume…")}
      </button>
      </section>
      <AppearanceColumn scale={props.scale} onScale={props.onScale} />
      <section class="dc-settings-col">
        <DevicePicker label={tr("Microphone", "Micro")} devices={state.inputDevices} value={state.inputDevice} onPick={(id) => call("audio", { inputDevice: id }).catch(ignore)} />
      </section>
      <section class="dc-settings-col">
        <DevicePicker label={tr("Audio output", "Sortie audio")} devices={state.outputDevices} value={state.outputDevice} onPick={(id) => call("audio", { outputDevice: id }).catch(ignore)} />
      </section>
      <section class="dc-settings-col">
      <h4 class="dc-cat">Options</h4>
      <Switch
        label={tr("Voice alerts", "Alertes vocales")}
        hint={tr("When a favorite friend joins a voice channel, or someone opens a favorite channel.", "Quand un ami favori va en vocal, ou que quelqu'un ouvre un salon favori.")}
        on={voiceAlerts}
        onToggle={() => setVoiceAlerts(!voiceAlerts)}
      />
      <Switch label={tr("Noise suppression", "Suppression du bruit")} on={state.noiseSuppression} onToggle={() => call("audio", { noiseSuppression: !state.noiseSuppression }).catch(ignore)} />
      <Switch label={tr("Echo cancellation", "Annulation de l'écho")} on={state.echoCancellation} onToggle={() => call("audio", { echoCancellation: !state.echoCancellation }).catch(ignore)} />
      <Switch label={tr("Automatic gain", "Gain automatique")} on={state.autoGain} onToggle={() => call("audio", { autoGain: !state.autoGain }).catch(ignore)} />
      <Switch
        label={tr("Streamer mode", "Mode streamer")}
        hint={tr("Blurs messages and names on the Xeneon (useful when live).", "Floute les messages et les noms sur le Xeneon (utile en live).")}
        on={streamer}
        onToggle={() => onStreamer(!streamer)}
      />
      </section>
      </div>
    </Sheet>
  );
}

// --- channels ------------------------------------------------------------------

export function FavoriteButton({ channelId, favorite }: { channelId: string; favorite: boolean }) {
  const call = useDiscordCall();
  return (
    <button
      class={`dc-star${favorite ? " on" : ""}`}
      aria-label={favorite ? tr("Remove from favorites", "Retirer des favoris") : tr("Add to favorites", "Ajouter aux favoris")}
      aria-pressed={favorite}
      onClick={(e) => {
        e.stopPropagation();
        call("favorite", { channelId, value: !favorite }).catch(ignore);
      }}
    >
      <StarIcon filled={favorite} />
    </button>
  );
}

const BellToggleIcon = ({ off }: { off: boolean }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M6 16V10.5a6 6 0 0 1 12 0V16l1.5 2h-15L6 16ZM10 21h4" />
    {off && <path d="M4 4l16 16" />}
  </svg>
);

/** A favorite channel: be told or not when someone opens it. */
export function ChannelAlertButton({ channelId, on }: { channelId: string; on: boolean }) {
  const call = useDiscordCall();
  return (
    <button
      class={`dc-star dc-bell${on ? " on" : ""}`}
      aria-label={on ? tr("Alert on: tell me when someone comes", "Alerte active : me prévenir quand quelqu'un arrive") : tr("Alert off", "Alerte coupée")}
      aria-pressed={on}
      onClick={(e) => {
        e.stopPropagation();
        call("channel-alert", { channelId, value: !on }).catch(ignore);
      }}
    >
      <BellToggleIcon off={!on} />
    </button>
  );
}

// --- chat ------------------------------------------------------------------------

const time = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });

function sizeText(bytes: number) {
  if (bytes < 1024) return `${bytes} ${tr("B", "o")}`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} ${tr("KB", "Ko")}`;
  return `${(bytes / 1024 ** 2).toFixed(1)} ${tr("MB", "Mo")}`;
}

function Text({ parts, onLink }: { parts: DiscordTextPart[]; onLink(url: string): void }) {
  // A message made only of custom emojis shows them big, like Discord.
  const jumbo = parts.length <= 27 && parts.every((p) => p.t === "emoji" || (p.t === "text" && !p.v.trim()));
  /** Spoilers tapped open. */
  const [shown, setShown] = useState<number[]>([]);
  const piece = (p: DiscordTextPart) => {
    switch (p.t) {
      case "link":
        return (
          <a class="dc-link" onClick={() => onLink(p.v)}>
            {p.v.replace(/^https?:\/\/(www\.)?/, "")}
          </a>
        );
      case "mention":
        return <span class="dc-mention">{p.v}</span>;
      case "emoji":
        return <img class="dc-emoji" src={HUB_HTTP + p.src} alt={`:${p.name}:`} title={`:${p.name}:`} draggable={false} />;
      default:
        return p.v;
    }
  };
  const styled = (r: Run, i: number) => {
    const cls = [r.bold && "b", r.italic && "i", r.underline && "u", r.strike && "s", r.code && "code"].filter(Boolean).join(" ");
    return (
      <span key={i} class={cls || undefined}>
        {piece(r.part)}
      </span>
    );
  };
  // The runs of one spoiler share one cover: a tap shows it whole, and only that (not the link under it).
  const out: preact.ComponentChildren[] = [];
  const runs = formatParts(parts);
  for (let i = 0; i < runs.length; i++) {
    const id = runs[i]!.spoiler;
    if (id === undefined) {
      out.push(styled(runs[i]!, i));
      continue;
    }
    const from = i;
    while (runs[i + 1]?.spoiler === id) i++;
    const inside = runs.slice(from, i + 1).map((r, j) => styled(r, from + j));
    out.push(
      shown.includes(id) ? (
        <span key={`s${id}`} class="dc-spoiler shown">
          {inside}
        </span>
      ) : (
        <span key={`s${id}`} class="dc-spoiler" role="button" aria-label={tr("Spoiler: tap to show", "Spoiler : touche pour afficher")} onClick={() => setShown((s) => [...s, id])}>
          <span aria-hidden="true">{inside}</span>
        </span>
      ),
    );
  }
  return <p class={jumbo ? "jumbo" : ""}>{out}</p>;
}

function Attachment({ a, onImage, onLink }: { a: DiscordAttachment; onImage(src: string): void; onLink(url: string): void }) {
  // Discord marks a picture sent as a spoiler in its file name.
  const [covered, setCovered] = useState(a.name.startsWith("SPOILER_"));
  if (a.kind === "image" && a.src) {
    const ratio = a.width && a.height ? `${a.width} / ${a.height}` : undefined;
    if (covered)
      return (
        <button class="dc-att-spoiler" style={ratio ? { aspectRatio: ratio } : undefined} onClick={() => setCovered(false)}>
          {tr("Spoiler: tap to show", "Spoiler : touche pour afficher")}
        </button>
      );
    return (
      <img
        class="dc-att-img"
        src={HUB_HTTP + a.src}
        style={ratio ? { aspectRatio: ratio } : undefined}
        alt={a.name}
        loading="lazy"
        draggable={false}
        onClick={() => onImage(a.src!)}
      />
    );
  }
  return (
    <button class="dc-att-file" onClick={() => a.url && onLink(a.url)}>
      <FileIcon />
      <span>
        <strong>{a.name}</strong>
        <small>
          {a.kind === "video" ? tr("Video · ", "Vidéo · ") : ""}
          {sizeText(a.size)} · {tr("open on the PC", "ouvrir sur le PC")}
        </small>
      </span>
    </button>
  );
}

function Message({ m, grouped, onImage, onLink }: { m: DiscordMessage; grouped: boolean; onImage(src: string): void; onLink(url: string): void }) {
  return (
    <div class={`dc-msg${grouped ? " grouped" : ""}`}>
      {m.reply && (
        <div class="dc-msg-reply">
          ↳ <strong>{m.reply.author}</strong> {m.reply.text}
        </div>
      )}
      {!grouped && <Avatar src={m.avatar} name={m.author} />}
      <div class="dc-msg-body">
        {!grouped && (
          <div class="dc-msg-head">
            <strong style={m.color ? { color: m.color } : undefined}>{m.author}</strong>
            {m.bot && <span class="dc-tag">BOT</span>}
            <time>{time(m.timestamp)}</time>
          </div>
        )}
        {m.parts.length > 0 && <Text parts={m.parts} onLink={onLink} />}
        {m.edited && <small class="dc-edited">{tr("(edited)", "(modifié)")}</small>}
        {m.attachments.map((a, i) => (
          <Attachment key={i} a={a} onImage={onImage} onLink={onLink} />
        ))}
        {m.embeds.map((e, i) =>
          e.title || e.description || e.image || e.thumbnail ? (
            <div key={i} class="dc-embed" style={e.color ? { borderColor: e.color } : undefined}>
              <div class="dc-embed-text">
                {e.site && <small>{e.site}</small>}
                {e.title && (e.url ? <a class="dc-link" onClick={() => onLink(e.url!)}>{e.title}</a> : <strong>{e.title}</strong>)}
                {e.description && <p>{e.description}</p>}
              </div>
              {e.thumbnail && <img class="dc-embed-thumb" src={HUB_HTTP + e.thumbnail} alt="" loading="lazy" draggable={false} />}
              {e.image && (
                <img class="dc-att-img" src={HUB_HTTP + e.image} alt="" loading="lazy" draggable={false} onClick={() => onImage(e.image!)} />
              )}
            </div>
          ) : null,
        )}
        {m.reactions.length > 0 && (
          <div class="dc-reactions">
            {m.reactions.map((r, i) => (
              <span key={i} class={`dc-reaction${r.me ? " me" : ""}`}>
                {r.src ? <img class="dc-emoji" src={HUB_HTTP + r.src} alt={r.emoji} draggable={false} /> : r.emoji}
                <b>{r.count}</b>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** What is being typed, per conversation: never carried over to another one, and found again when coming back. */
const drafts = new Map<string, string>();

/**
 * Message bar. Discord has no API to send: the hub types the text into the Discord app on the
 * PC (it comes to the front for a moment). Quick replies avoid needing a keyboard on the Edge.
 */
/** Edit: a pencil. Drawn here: icons.tsx is the hub's, and an older hub would not have it. */
export const PencilIcon = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4 20l1-4.5L16.2 4.3a1.8 1.8 0 0 1 2.5 0l1 1a1.8 1.8 0 0 1 0 2.5L8.5 19 4 20ZM14 6.5l3.5 3.5" />
  </svg>
);

function Composer({ chatId, label, onQuick }: { chatId: string; label: string; onQuick?(): void }) {
  const call = useDiscordCall();
  const { toast } = useNav();
  const [text, setText] = useState(() => drafts.get(chatId) ?? "");
  const type = (v: string) => {
    if (v) drafts.set(chatId, v);
    else drafts.delete(chatId);
    setText(v);
  };
  const [busy, setBusy] = useState(false);
  const quick = useQuickReplies();

  const send = (value: string) => {
    const v = value.trim();
    if (!v || busy) return;
    setBusy(true);
    call("send", { channelId: chatId, text: v }, 20_000)
      .then(() => {
        if (v === drafts.get(chatId)?.trim()) type("");
        toast(tr("Sent through Discord", "Envoyé via Discord"));
      }, ignore)
      .finally(() => setBusy(false));
  };

  return (
    <div class="dc-composer-wrap">
      <div class="dc-quick">
        {quick.map((q) => (
          <button key={q} class="dc-quick-chip" disabled={busy} onClick={() => send(q)}>
            {q}
          </button>
        ))}
        {onQuick && (
          <button class="dc-quick-chip edit" onClick={onQuick} aria-label={tr("Edit the quick replies", "Modifier les réponses rapides")}>
            <PencilIcon />
          </button>
        )}
      </div>
      <form
        class="dc-composer"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <input
          value={text}
          maxLength={2000}
          placeholder={tr(`Message ${label}`, `Envoyer un message dans ${label}`)}
          onInput={(e) => type(e.currentTarget.value)}
          enterKeyHint="send"
        />
        <button type="submit" class="dc-send" disabled={busy || !text.trim()} aria-label={tr("Send", "Envoyer")}>
          <SendIcon />
        </button>
      </form>
    </div>
  );
}

const SYSTEM_ICON: Record<NonNullable<DiscordMessage["system"]>["kind"], string> = {
  call: "📞",
  join: "→",
  pin: "📌",
  boost: "✦",
  other: "•",
};

/** Calls, joins, pins…: one centered line, like the Discord client. */
function SystemLine({ m }: { m: DiscordMessage }) {
  const s = m.system!;
  return (
    <div class={`dc-sysmsg ${s.kind}${/^(Appel manqué|Missed call)/.test(s.text) ? " missed" : ""}`}>
      <span class="dc-sysmsg-icon">{SYSTEM_ICON[s.kind]}</span>
      <span>{s.text}</span>
      <time>{time(m.timestamp)}</time>
    </div>
  );
}

export function Chat({
  state,
  messages,
  big,
  onBig,
  onMembers,
  onQuick,
  onHide,
}: {
  state: DiscordState;
  messages: DiscordMessage[];
  big?: boolean;
  onBig?(): void;
  /** DM / group: show its members. */
  onMembers?(channelId: string): void;
  /** Edit the quick replies. */
  onQuick?(): void;
  /** Hides the chat's own card (wide layouts). */
  onHide?(): void;
}) {
  const call = useDiscordCall();
  const { toast } = useNav();
  const list = useRef<HTMLDivElement>(null);
  const [image, setImage] = useState<string | null>(null);
  const last = messages[messages.length - 1]?.id;
  const chat = state.chat;
  const dms = useDms();
  const group = chat?.kind === "dm" && !!dms?.find((d) => d.id === chat.id)?.group;

  /** At the bottom: follows new messages. Scrolled up to read: stays there, a button tells what arrived. */
  const follow = useRef(true);
  const seenLast = useRef(last);
  const [fresh, setFresh] = useState(false);
  const toBottom = () => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
    follow.current = true;
    setFresh(false);
  };
  useEffect(toBottom, [chat?.id]);
  useEffect(() => {
    const added = !!last && last !== seenLast.current && messages.some((m) => m.id === last);
    seenLast.current = last;
    if (follow.current || messages[messages.length - 1]?.authorId === state.user?.id) toBottom();
    else if (added) setFresh(true);
  }, [last]);
  const onScroll = () => {
    const el = list.current;
    if (!el) return;
    follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    if (follow.current) setFresh(false);
  };

  const openLink = (messageId: string) => (url: string) =>
    call("open-link", { messageId, url }).then(() => toast(tr("Opened on the PC", "Ouvert sur le PC")), ignore);

  return (
    <div class={`dc-chat${chat?.kind === "dm" ? " dm" : ""}`}>
      <header class="dc-chat-head">
        {chat?.kind === "text" ? <HashIcon /> : group ? <PeopleIcon /> : chat?.kind === "dm" ? <span class="dc-at">@</span> : <HeadphonesIcon />}
        <span>
          <strong>{chat ? (chat.kind === "voice" ? `Chat · ${chat.name}` : chat.name) : "Chat"}</strong>
          {chat?.guild && <small>{chat.guild}</small>}
        </span>
        {chat?.kind === "dm" && onMembers && (
          <button class="dc-icon-btn" onClick={() => onMembers(chat.id)} aria-label={tr("Members", "Membres")}>
            <PeopleIcon />
          </button>
        )}
        {chat && chat.kind !== "voice" && (
          <button class="dc-chip" onClick={() => call("chat", { channelId: null }).catch(ignore)}>
            {state.channel ? tr("Channel chat", "Chat du salon") : tr("Close", "Fermer")}
          </button>
        )}
        {chat && onBig && (
          <button class="dc-icon-btn" onClick={onBig} aria-label={big ? tr("Shrink the chat", "Réduire le chat") : tr("Enlarge the chat", "Agrandir le chat")} aria-pressed={!!big}>
            {big ? <ShrinkIcon /> : <ExpandIcon />}
          </button>
        )}
        {onHide && (
          <button class="dc-icon-btn dc-chat-fold" onClick={onHide} aria-label={tr("Hide the chat", "Cacher le chat")}>
            <CompactIcon />
          </button>
        )}
      </header>
      {/* A picture that loads makes the list taller: stay at the bottom ("load" does not bubble, hence the capture). */}
      <div class="dc-chat-list" ref={list} onScroll={onScroll} onLoadCapture={() => follow.current && toBottom()}>
        {!chat ? (
          <div class="empty">
            {tr("Join a voice channel or pick a text channel in the channel list.", "Rejoins un salon vocal ou choisis un salon textuel dans la liste des salons.")}
          </div>
        ) : messages.length === 0 ? (
          <div class="empty">{chat.loading ? tr("Loading messages…", "Chargement des messages…") : tr("No messages.", "Aucun message.")}</div>
        ) : (
          messages.map((m, i) => {
            if (m.system) return <SystemLine key={m.id} m={m} />;
            const prev = messages[i - 1];
            const grouped = !!prev && !prev.system && !m.reply && prev.authorId === m.authorId && m.timestamp - prev.timestamp < 5 * 60_000;
            return <Message key={m.id} m={m} grouped={grouped} onImage={setImage} onLink={openLink(m.id)} />;
          })
        )}
      </div>
      {fresh && (
        <div class="dc-fresh">
          <button class="dc-chip strong" onClick={toBottom}>
            {tr("New messages", "Nouveaux messages")}
          </button>
        </div>
      )}
      {chat && (
        <Composer
          key={chat.id}
          chatId={chat.id}
          onQuick={onQuick}
          label={chat.kind === "voice" ? tr("the channel chat", "le chat du salon") : group ? chat.name : chat.kind === "dm" ? `@${chat.name}` : `#${chat.name}`}
        />
      )}
      {image && (
        <div class="dc-lightbox" onClick={() => setImage(null)}>
          <img src={HUB_HTTP + image} alt="" draggable={false} />
        </div>
      )}
    </div>
  );
}
