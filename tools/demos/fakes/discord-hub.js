// Demo stand-in for EdgeCord's PC side: a scripted voice channel, chat and DMs, no Discord needed.
// Scripted moments are triggered over HTTP: GET /m/discord/demo/<name>.
"use strict";

const now = Date.now();
const P = (id) => `/m/discord/a/${id}.svg`;

const people = {
  raid: { name: "Raid", c1: "#6A5FD6", c2: "#3B30A6" },
  milo: { name: "Milo", c1: "#3E8FB0", c2: "#1F5C78" },
  kenza: { name: "Kenza", c1: "#D16D97", c2: "#8E3A62" },
  jules: { name: "Jules", c1: "#D9A43B", c2: "#9A6A16" },
  sasha: { name: "Sasha", c1: "#3DBE8B", c2: "#1E7A57" },
  noor: { name: "Noor", c1: "#E07A5F", c2: "#A4442C" },
  ines: { name: "Ines", c1: "#E58FB4", c2: "#A34C78" },
  theo: { name: "Theo", c1: "#7FC8C2", c2: "#2F7F7A" },
  lina: { name: "Lina", c1: "#8FA6FF", c2: "#4C62C9" },
};

const voiceUser = (id, extra = {}) => ({
  id,
  name: people[id].name,
  avatar: P(id),
  speaking: false,
  mute: false,
  deaf: false,
  volume: 100,
  localMute: false,
  self: id === "raid",
  streaming: false,
  video: false,
  ...extra,
});

const GUILD = { id: "g1", name: "Night Owls", icon: "/m/discord/g/g1.svg" };
const GUILD2 = { id: "g2", name: "Pixel Club", icon: "/m/discord/g/g2.svg" };

const state = {
  status: "ready",
  user: { id: "raid", name: "Raid", avatar: P("raid") },
  mute: false,
  deaf: false,
  inputVolume: 100,
  outputVolume: 100,
  mode: "voice",
  channel: {
    id: "vc1",
    name: "Squad night",
    guildId: GUILD.id,
    guild: GUILD.name,
    guildIcon: GUILD.icon,
    since: now - (23 * 60 + 41) * 1000,
    users: [voiceUser("raid"), voiceUser("milo"), voiceUser("kenza"), voiceUser("jules", { volume: 80 }), voiceUser("sasha", { mute: true })],
  },
  chat: { id: "vc1", name: "Squad night", guild: GUILD.name, kind: "voice" },
  favorites: ["vc1", "vc3"],
  pinnedGuilds: [GUILD.id],
  recentGuilds: [GUILD.id, GUILD2.id],
  video: false,
  screenshare: false,
  inputDevices: [{ id: "mic", name: "Microphone (USB)" }],
  outputDevices: [{ id: "out", name: "Headphones" }],
  inputDevice: "mic",
  outputDevice: "out",
  noiseSuppression: true,
  echoCancellation: true,
  autoGain: true,
  unread: 0,
  ringing: null,
  missingScopes: false,
};

// Volume profiles and soundboard, made up too.
const profiles = [
  { id: "p-game", name: "Game", people: [{ id: "milo", volume: 120 }, { id: "kenza", volume: 90 }, { id: "jules", volume: 60 }, { id: "sasha", volume: 100 }, { id: "noor", volume: 110 }] },
  { id: "p-evening", name: "Evening", people: [{ id: "milo", volume: 100 }, { id: "kenza", volume: 100 }, { id: "jules", volume: 80 }, { id: "sasha", volume: 100 }, { id: "noor", volume: 100 }] },
];
for (const p of profiles) for (const x of p.people) Object.assign(x, { name: people[x.id].name, avatar: P(x.id), localMute: false });
const sounds = [
  ["1", "Airhorn", "📯"],
  ["2", "Applause", "👏"],
  ["3", "Drum roll", "🥁"],
  ["4", "Sad trombone", "🎺"],
  ["5", "Crickets", "🦗"],
  ["6", "Level up", "🎮"],
].map(([id, name, emoji]) => ({ id, name, emoji, guildId: GUILD.id, guild: GUILD.name }));

let seq = 0;
const msg = (who, text, ago, extra = {}) => ({
  id: `m${++seq}`,
  authorId: who,
  author: people[who].name,
  avatar: P(who),
  content: text,
  parts: [{ t: "text", v: text }],
  attachments: [],
  embeds: [],
  reactions: [],
  timestamp: Date.now() - ago * 1000,
  edited: false,
  bot: false,
  ...extra,
});

const voiceChat = [
  msg("jules", "who's up for ranked tonight?", 1260),
  msg("kenza", "me, after dinner", 1180),
  msg("milo", "same, ping me", 1150),
  msg("raid", "joining the voice now", 940),
  msg("sasha", "mic's broken again, I'll type here 😅", 610, { reactions: [{ emoji: "😂", count: 3, me: true }] }),
  msg("jules", "gg everyone, that last round was close", 95),
];
const dmChat = [
  msg("lina", "hey, are you still on tonight?", 3600),
  msg("raid", "yes, in the squad channel", 3500),
];
let messages = voiceChat;

const notifications = [];
let ctx;

// Favorite friends: Lina in voice on this server, Noor on none until "friend-noor".
let friends = ["lina", "noor", "ines"];
const voiceOf = { lina: { channelId: "vc2", channel: "Chill lounge", guildId: GUILD.id, guild: GUILD.name, guildIcon: GUILD.icon } };
const friend = (id) => ({ id, name: people[id].name, avatar: P(id), voice: voiceOf[id] || (state.channel && state.channel.users.some((u) => u.id === id) ? { channelId: "vc1", channel: "Squad night", guildId: GUILD.id, guild: GUILD.name, guildIcon: GUILD.icon } : undefined) });
const tellFriends = () => ctx.broadcast("friends", friends.map(friend));
let dmUnread = 0;
function comes(id) {
  voiceOf[id] = { channelId: "vc5", channel: "Late night", guildId: GUILD2.id, guild: GUILD2.name, guildIcon: GUILD2.icon };
  tellFriends();
  ctx.broadcast("voice-alert", { id: `v${++seq}`, kind: "voice", channelId: "vc5", title: people[id].name, body: "", icon: P(id), timestamp: Date.now(), direct: false, voice: { ...voiceOf[id], userId: id, friend: true } });
}

const push = () => ctx && ctx.broadcast("state", state);

// --- people talking: one main speaker at a time, sometimes a short overlap ---
const talkers = ["raid", "milo", "kenza", "jules", "noor"];
let speaker = "milo";
function talk() {
  const users = state.channel ? state.channel.users : [];
  const here = users.filter((u) => talkers.includes(u.id) && !u.mute && !(u.self && state.mute));
  if (here.length) {
    if (Math.random() < 0.55 || !here.some((u) => u.id === speaker)) speaker = here[Math.floor(Math.random() * here.length)].id;
    const overlap = Math.random() < 0.2 ? here[Math.floor(Math.random() * here.length)].id : null;
    for (const u of users) u.speaking = u.id === speaker || u.id === overlap;
    if (Math.random() < 0.18) for (const u of users) u.speaking = false; // a breath
    if (state.mute) users.find((u) => u.self).speaking = false;
    push();
  }
  setTimeout(talk, 380 + Math.random() * 520);
}

const scripted = {
  leave() {
    state.channel = null;
    state.chat = null;
    push();
  },
  "msg-milo"() {
    const m = msg("milo", "one more round? 🎮", 0);
    voiceChat.push(m);
    if (messages === voiceChat) ctx.broadcast("message", m);
  },
  "msg-kenza"() {
    const m = msg("kenza", "yes, give me 2 min", 0);
    voiceChat.push(m);
    if (messages === voiceChat) ctx.broadcast("message", m);
  },
  "join-noor"() {
    state.channel.users.push(voiceUser("noor"));
    push();
  },
  "friend-noor": () => comes("noor"),
  "friend-ines": () => comes("ines"),
  "channel-open"() {
    ctx.broadcast("voice-alert", { id: `v${++seq}`, kind: "voice", channelId: "vc3", title: "Theo", body: "", icon: P("theo"), timestamp: Date.now(), direct: false, voice: { channelId: "vc3", channel: "Ranked 5v5", guildId: GUILD.id, guild: GUILD.name, guildIcon: GUILD.icon, userId: "theo", friend: false } });
  },
  ring() {
    state.ringing = { channelId: "dm-noor", title: "Noor", icon: P("noor") };
    push();
  },
  "ring-stop"() {
    state.ringing = null;
    push();
  },
  "dm-lina"() {
    const m = msg("lina", dmChat.some((x) => x.content.startsWith("saw")) ? "joining you in a minute" : "saw your clip, that was insane 🔥", 0);
    dmChat.push(m);
    const n = { id: `n${++seq}`, kind: "dm", channelId: "dm-lina", title: "Lina", body: m.content, icon: P("lina"), timestamp: Date.now(), direct: true };
    notifications.unshift(n);
    state.unread++;
    dmUnread++;
    ctx.broadcast("dms-changed", null);
    ctx.broadcast("notification", n);
    push();
  },
};

// --- pictures: soft two-tone avatars with an initial, and two server icons ---
function avatar(id) {
  const p = people[id];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.c1}"/><stop offset="1" stop-color="${p.c2}"/></linearGradient></defs><rect width="128" height="128" fill="url(#g)"/><circle cx="64" cy="50" r="22" fill="#fff" fill-opacity=".9"/><path d="M22 128c4-30 22-44 42-44s38 14 42 44z" fill="#fff" fill-opacity=".9"/></svg>`;
}
function guildIcon(id) {
  const [bg, txt] = id === "g1" ? ["#2A2288", "NO"] : ["#1F6F5C", "PC"];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="${bg}"/><text x="64" y="78" font-family="Segoe UI, sans-serif" font-size="44" font-weight="700" fill="#fff" text-anchor="middle">${txt}</text></svg>`;
}

const mini = (id) => ({ id, name: people[id].name, avatar: P(id) });
const voiceInfo = () => [
  { id: "vc1", name: "Squad night", guildId: GUILD.id, guild: GUILD.name, guildIcon: GUILD.icon, userLimit: 0, count: state.channel ? state.channel.users.length : 0, users: state.channel ? state.channel.users.map((u) => mini(u.id)) : [] },
  { id: "vc2", name: "Chill lounge", guildId: GUILD.id, guild: GUILD.name, guildIcon: GUILD.icon, userLimit: 0, count: 2, users: [mini("lina"), mini("sasha")] },
  { id: "vc3", name: "Ranked 5v5", guildId: GUILD.id, guild: GUILD.name, guildIcon: GUILD.icon, userLimit: 5, count: 0, users: [] },
  { id: "vc4", name: "AFK", guildId: GUILD.id, guild: GUILD.name, guildIcon: GUILD.icon, userLimit: 0, count: 0, users: [] },
];

module.exports = {
  default: {
    info: { id: "discord", name: "EdgeCord", version: "1.7.0" },
    start(c) {
      ctx = c;
      setTimeout(talk, 600);
    },
    handle(action, payload) {
      payload = payload || {};
      switch (action) {
        case "state":
          return state;
        case "messages":
          return messages;
        case "notifications":
          return notifications;
        case "mute":
          state.mute = typeof payload.value === "boolean" ? payload.value : !state.mute;
          state.channel && (state.channel.users[0].mute = state.mute);
          push();
          return null;
        case "deafen":
          state.deaf = typeof payload.value === "boolean" ? payload.value : !state.deaf;
          push();
          return null;
        case "video":
          state.video = !state.video;
          push();
          return null;
        case "screenshare":
          state.screenshare = !state.screenshare;
          push();
          return null;
        case "places":
          return { favorites: voiceInfo().filter((v) => state.favorites.includes(v.id)), recents: voiceInfo().slice(0, 2) };
        case "guilds":
          return [GUILD, GUILD2];
        case "channels":
          return payload.guildId === GUILD.id
            ? { voice: voiceInfo(), text: [{ id: "t1", name: "general" }, { id: "t2", name: "clips" }, { id: "t3", name: "lfg" }] }
            : { voice: [], text: [{ id: "t4", name: "general" }] };
        case "dms":
          return [{ id: "dm-lina", name: "Lina", icon: P("lina"), lastAt: Date.now(), preview: dmChat[dmChat.length - 1].content, unread: dmUnread }];
        case "chat":
          if (payload.channelId === "dm-lina") {
            state.chat = { id: "dm-lina", name: "Lina", kind: "dm" };
            messages = dmChat;
          } else {
            state.chat = { id: "vc1", name: "Squad night", guild: GUILD.name, kind: "voice" };
            messages = voiceChat;
          }
          push();
          ctx.broadcast("messages", messages);
          return null;
        case "decline":
        case "answer":
          state.ringing = null;
          push();
          return null;
        case "friends":
          return friends.map(friend);
        case "people": {
          const q = (payload.query || "").toLowerCase();
          return Object.keys(people).filter((id) => id !== "raid" && people[id].name.toLowerCase().includes(q)).map(friend);
        }
        case "friend":
          friends = friends.filter((id) => id !== payload.userId);
          if (payload.value) friends.push(payload.userId);
          tellFriends();
          return null;
        case "channel-alert":
          state.quietChannels = (state.quietChannels || []).filter((id) => id !== payload.channelId);
          if (!payload.value) state.quietChannels.push(payload.channelId);
          push();
          return null;
        case "notifications-read":
          state.unread = 0;
          push();
          return null;
        case "clear-notifications":
        case "seen":
          dmUnread = 0;
          ctx.broadcast("dms-changed", null);
          state.unread = 0;
          notifications.length = 0;
          ctx.broadcast("notifications", notifications);
          push();
          return null;
        case "sounds":
          return sounds;
        case "user": {
          const u = state.channel && state.channel.users.find((x) => x.id === payload.userId);
          if (u) {
            if (typeof payload.volume === "number") u.volume = payload.volume;
            if (typeof payload.localMute === "boolean") u.localMute = payload.localMute;
            push();
          }
          return null;
        }
        case "volume-profiles":
          return profiles;
        case "apply-volume-profile": {
          const p = profiles.find((x) => x.id === payload.id);
          state.volumeProfile = p.id;
          for (const x of p.people) {
            const u = state.channel && state.channel.users.find((y) => y.id === x.id);
            if (u) Object.assign(u, { volume: x.volume, localMute: x.localMute });
          }
          push();
          return null;
        }
        case "save-volume-profile": {
          let p = profiles.find((x) => x.id === payload.id);
          if (!p) profiles.push((p = { id: `p${++seq}`, people: [] }));
          if (payload.name) p.name = payload.name;
          if (!payload.id || payload.capture) {
            p.people = state.channel.users.filter((u) => !u.self).map((u) => ({ id: u.id, name: u.name, avatar: u.avatar, volume: u.volume, localMute: u.localMute }));
            state.volumeProfile = p.id;
          }
          ctx.broadcast("volume-profiles-changed", null);
          push();
          return p;
        }
        case "delete-volume-profile":
          profiles.splice(profiles.findIndex((x) => x.id === payload.id), 1);
          ctx.broadcast("volume-profiles-changed", null);
          return null;
        case "dm-calls":
          return {};
        case "dm-info":
          return { id: "dm-lina", name: "Lina", group: false, members: [{ ...mini("lina"), inCall: false }], inCall: 0 };
        default:
          return null;
      }
    },
    http(sub, _req, res) {
      let m = /^\/a\/(\w+)\.svg$/.exec(sub);
      if (m && people[m[1]]) {
        res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "no-store" });
        res.end(avatar(m[1]));
        return true;
      }
      m = /^\/g\/(\w+)\.svg$/.exec(sub);
      if (m) {
        res.writeHead(200, { "content-type": "image/svg+xml" });
        res.end(guildIcon(m[1]));
        return true;
      }
      m = /^\/demo\/([\w-]+)$/.exec(sub);
      if (m && scripted[m[1]]) {
        scripted[m[1]]();
        res.writeHead(200, { "content-type": "text/plain", "access-control-allow-origin": "*" });
        res.end("ok");
        return true;
      }
      return false;
    },
  },
};
