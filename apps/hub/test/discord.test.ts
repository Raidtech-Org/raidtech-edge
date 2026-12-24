import assert from "node:assert/strict";
import { test } from "node:test";
import { setLang } from "../src/i18n.ts";
import { FrameDecoder, OP, encodeFrame } from "../src/modules/discord/ipc.ts";
import {
  CORE_SCOPES,
  IMAGE_ROUTE_RE,
  amplitudeToPerceptual,
  dmPeer,
  groupName,
  mergeMembers,
  moveById,
  rosterFromMessages,
  pushRecentGuild,
  perceptualToAmplitude,
  upsertDm,
  MAX_RECENTS,
  cleanOutgoing,
  hasScopes,
  toNotification,
  toSound,
  MEDIA_ROUTE_RE,
  MediaRegistry,
  SCOPES,
  parseParts,
  parsePlaces,
  pushRecent,
  avatarPath,
  clamp,
  defaultDiscordConfig,
  guildIconPath,
  parseDiscordConfig,
  parseTokens,
  readableContent,
  toMessage,
  toVoiceUser,
  tokensFromResponse,
} from "../src/modules/discord/state.ts";

const ID = "123456789012345678";
const HASH = "0123456789abcdef0123456789abcdef";

test("frames round-trip, even split across chunks", () => {
  const a = encodeFrame(OP.FRAME, { cmd: "DISPATCH", evt: "READY", data: { v: 1, é: "ü" } });
  const b = encodeFrame(OP.PING, { x: 1 });
  const all = Buffer.concat([a, b]);
  const dec = new FrameDecoder();
  const frames = [...dec.push(all.subarray(0, 5)), ...dec.push(all.subarray(5, a.length + 3)), ...dec.push(all.subarray(a.length + 3))];
  assert.deepEqual(frames, [
    { op: OP.FRAME, data: { cmd: "DISPATCH", evt: "READY", data: { v: 1, é: "ü" } } },
    { op: OP.PING, data: { x: 1 } },
  ]);
});

test("decoder rejects absurd lengths", () => {
  const bad = Buffer.alloc(8);
  bad.writeInt32LE(1, 0);
  bad.writeInt32LE(-5, 4);
  assert.throws(() => new FrameDecoder().push(bad));
});

test("config: empty is 'not set up', partial is reported, complete is accepted", () => {
  assert.deepEqual(parseDiscordConfig(defaultDiscordConfig()), { warnings: [] });
  assert.equal(parseDiscordConfig(null).config, undefined);
  assert.equal(parseDiscordConfig({ clientId: "abc", clientSecret: "s" }).warnings.length, 1);
  assert.equal(parseDiscordConfig({ clientId: ID }).warnings.length, 1);
  assert.deepEqual(parseDiscordConfig({ clientId: ` ${ID} `, clientSecret: "s" }).config, {
    clientId: ID,
    clientSecret: "s",
    redirectUri: "http://localhost",
  });
});

test("tokens are bound to their application id and must cover every scope", () => {
  const t = tokensFromResponse(ID, { access_token: "a", refresh_token: "r", expires_in: 10, scope: SCOPES.join(" ") }, 1000);
  assert.deepEqual(t, { clientId: ID, accessToken: "a", refreshToken: "r", expiresAt: 11_000, scopes: SCOPES });
  assert.deepEqual(parseTokens(t, ID), t);
  assert.equal(parseTokens(t, "999999999999999999"), undefined);
  // Saved before a scope was added (or without scopes at all): authorize again.
  assert.equal(parseTokens({ ...t, scopes: ["rpc", "rpc.voice.read", "rpc.voice.write"] }, ID), undefined);
  assert.equal(parseTokens({ ...t, scopes: undefined }, ID), undefined);
  assert.throws(() => tokensFromResponse(ID, { error: "invalid_grant" }));
});

test("image paths are strictly validated", () => {
  assert.equal(avatarPath(ID, HASH), `/m/discord/avatars/${ID}/${HASH}.png`);
  assert.equal(avatarPath(ID, `a_${HASH}`), `/m/discord/avatars/${ID}/a_${HASH}.png`);
  assert.equal(avatarPath(ID, null), undefined);
  assert.equal(avatarPath(ID, "../../x"), undefined);
  assert.equal(guildIconPath(ID, `https://cdn.discordapp.com/icons/${ID}/${HASH}.webp`), `/m/discord/icons/${ID}/${HASH}.png`);
  assert.equal(guildIconPath(ID, `https://cdn.discordapp.com/icons/999999999999999999/${HASH}.webp`), undefined);
  assert.equal(guildIconPath(ID, null), undefined);
  assert.deepEqual(IMAGE_ROUTE_RE.exec(`/icons/${ID}/${HASH}.png`)?.slice(1), ["icons", ID, HASH]);
  assert.ok(IMAGE_ROUTE_RE.test(`/avatars/${ID}/${HASH}.png`));
  assert.ok(!IMAGE_ROUTE_RE.test(`/avatars/${ID}/../${HASH}.png`));
  assert.ok(!IMAGE_ROUTE_RE.test(`/emojis/${ID}/${HASH}.png`));
});

test("clamp", () => {
  assert.equal(clamp(250, 0, 200), 200);
  assert.equal(clamp(-3, 0, 100), 0);
  assert.equal(clamp(42.6, 0, 100), 43);
  assert.equal(clamp("50", 0, 100), undefined);
  assert.equal(clamp(Number.NaN, 0, 100), undefined);
});

test("voice states map to widget users", () => {
  const u = toVoiceUser(
    {
      nick: null,
      mute: true,
      volume: 800,
      user: { id: ID, username: "raid", global_name: "Raid", avatar: HASH },
      voice_state: { self_mute: true, self_deaf: false, mute: false, deaf: false, suppress: false, self_stream: true },
    },
    true,
    ID,
  );
  assert.deepEqual(u, {
    id: ID,
    name: "Raid",
    avatar: avatarPath(ID, HASH),
    speaking: true,
    mute: true,
    deaf: false,
    volume: 200,
    localMute: true,
    self: true,
    streaming: true,
    video: false,
  });
  const other = toVoiceUser({ nick: "Boss", user: { id: ID, username: "x" } }, false, "1");
  assert.equal(other?.name, "Boss");
  assert.equal(other?.volume, 100);
  assert.equal(other?.self, false);
  assert.equal(toVoiceUser({}, false), undefined);
});

test("messages: markup becomes readable text", () => {
  assert.equal(
    readableContent(`salut <@${ID}> et <@!1> dans <#2> pour <@&3> <:pog:${ID}> <a:dance:${ID}>`, [{ id: ID, global_name: "Raid" }]),
    "salut @Raid et @user dans #channel pour @role :pog: :dance:",
  );
});

test("messages: parts split links, mentions and custom emojis", () => {
  assert.deepEqual(parseParts(`vu <@${ID}> ? https://example.com/a?b=1. et <https://x.org> <:pog:${ID}>!`, [{ id: ID, username: "raid" }]), [
    { t: "text", v: "vu " },
    { t: "mention", v: "@raid" },
    { t: "text", v: " ? " },
    { t: "link", v: "https://example.com/a?b=1" },
    { t: "text", v: ". et " },
    { t: "link", v: "https://x.org" },
    { t: "text", v: " " },
    { t: "emoji", name: "pog", src: `/m/discord/emojis/${ID}.png` },
    { t: "text", v: "!" },
  ]);
  assert.deepEqual(parseParts("juste du texte"), [{ t: "text", v: "juste du texte" }]);
});

test("messages: attachments, embeds, reactions, replies and allowed links", () => {
  const media = new MediaRegistry();
  const first = toMessage({ id: "9", content: "salut", author: { id: ID, username: "raid" } }, media)!.message;
  const parsed = toMessage(
    {
      id: "10",
      content: "regarde https://example.com",
      author: { id: ID, username: "raid", avatar: HASH, bot: false },
      author_color: "#ff0000",
      timestamp: "2026-12-02T16:00:00.000Z",
      attachments: [
        {
          filename: "a.png",
          size: 10,
          url: "https://cdn.discordapp.com/attachments/1/2/a.png?ex=1",
          proxy_url: "https://media.discordapp.net/attachments/1/2/a.png?ex=1",
          width: 1920,
          height: 1080,
          content_type: "image/png",
        },
        { filename: "doc.pdf", size: 99, url: "https://cdn.discordapp.com/attachments/1/2/doc.pdf" },
      ],
      embeds: [
        {
          type: "link",
          title: "Example",
          url: "https://example.com",
          color: 0x00ff00,
          provider: { name: "Site" },
          thumbnail: { proxy_url: "https://images-ext-1.discordapp.net/x.png" },
        },
        { type: "rich", image: { url: "https://evil.example/tracker.png" } },
      ],
      reactions: [
        { emoji: { id: null, name: "👍" }, count: 2, me: true },
        { emoji: { id: ID, name: "pog" }, count: 1, me: false },
      ],
      message_reference: { message_id: "9" },
      edited_timestamp: null,
    },
    media,
    (id) => (id === "9" ? first : undefined),
  )!;
  const m = parsed.message;
  assert.equal(m.content, "regarde https://example.com");
  assert.equal(m.color, "#ff0000");
  assert.equal(m.attachments[0]!.kind, "image");
  assert.match(m.attachments[0]!.src!, /^\/m\/discord\/media\/[0-9a-f]{24}$/);
  assert.equal(media.get(m.attachments[0]!.src!.split("/").pop()!), "https://media.discordapp.net/attachments/1/2/a.png?ex=1&width=960&height=540");
  assert.deepEqual(m.attachments[1], {
    name: "doc.pdf",
    size: 99,
    kind: "file",
    url: "https://cdn.discordapp.com/attachments/1/2/doc.pdf",
    width: undefined,
    height: undefined,
    src: undefined,
  });
  assert.deepEqual(m.embeds[0], {
    title: "Example",
    description: undefined,
    url: "https://example.com",
    site: "Site",
    color: "#00ff00",
    image: undefined,
    thumbnail: m.embeds[0]!.thumbnail,
  });
  assert.ok(m.embeds[0]!.thumbnail);
  assert.equal(m.embeds[1]!.image, undefined, "non-Discord hosts are never proxied");
  assert.deepEqual(m.reactions, [
    { emoji: "👍", src: undefined, count: 2, me: true },
    { emoji: "pog", src: `/m/discord/emojis/${ID}.png`, count: 1, me: false },
  ]);
  assert.deepEqual(m.reply, { author: "raid", text: "salut" });
  assert.ok(parsed.links.has("https://example.com"));
  assert.ok(parsed.links.has("https://cdn.discordapp.com/attachments/1/2/doc.pdf"));
  assert.ok(!parsed.links.has("https://evil.example/other"));
  assert.equal(toMessage({ id: "1" }), undefined);
});

test("messages: a lone GIF link shows only the picture", () => {
  const url = "https://tenor.com/view/x-123";
  const m = toMessage({
    id: "1",
    content: url,
    author: { id: ID, username: "raid" },
    embeds: [{ type: "gifv", url, provider: { name: "Tenor" }, thumbnail: { proxy_url: "https://images-ext-1.discordapp.net/g.png" } }],
  })!;
  assert.deepEqual(m.message.parts, []);
  assert.equal(m.message.embeds.length, 1);
  assert.equal(m.message.embeds[0]!.title, undefined);
  assert.ok(m.message.embeds[0]!.image);
  assert.equal(m.message.content, url, "plain text keeps the link for reply excerpts");
});

test("tokens with the core scopes keep working; extras are reported missing", () => {
  const core = tokensFromResponse(ID, { access_token: "a", refresh_token: "r", scope: CORE_SCOPES.join(" ") });
  assert.ok(parseTokens(core, ID));
  assert.equal(hasScopes(core.scopes), false);
  assert.equal(hasScopes([...SCOPES]), true);
});

test("soundboard sounds", () => {
  const names = new Map([[ID, "Mon serveur"]]);
  assert.deepEqual(toSound({ sound_id: "42", name: "airhorn", guild_id: ID, emoji_name: "📯", emoji_id: null }, names), {
    id: "42",
    name: "airhorn",
    guildId: ID,
    guild: "Mon serveur",
    emoji: "📯",
    emojiSrc: undefined,
  });
  assert.equal(toSound({ soundId: "1", name: "quack", guildId: "DEFAULT" })?.guild, "Default");
  assert.equal(toSound({ sound_id: "1", name: "x", guild_id: ID, emoji_id: ID, emoji_name: "pog" })?.emojiSrc, `/m/discord/emojis/${ID}.png`);
  assert.equal(toSound({ sound_id: "1", name: "x", guild_id: ID, available: false }), undefined);
  assert.equal(toSound({ sound_id: "../x", name: "x", guild_id: ID }), undefined);
});

test("notifications: DMs, mentions and calls", () => {
  const media = new MediaRegistry();
  const dm = toNotification(
    {
      channel_id: ID,
      title: "Raid",
      body: "salut",
      icon_url: "https://cdn.discordapp.com/avatars/1/2.png",
      message: { id: "7", type: 0, author: { id: ID, username: "raid", avatar: HASH }, timestamp: "2026-12-02T16:00:00.000Z" },
    },
    media,
  )!;
  assert.equal(dm.kind, "dm");
  assert.equal(dm.direct, true);
  assert.equal(dm.icon, avatarPath(ID, HASH));
  const mention = toNotification({ channel_id: ID, title: "#général", body: "@Raid gg", message: { id: "8", guild_id: ID } }, media)!;
  assert.equal(mention.kind, "mention");
  assert.equal(mention.direct, false);
  const call = toNotification({ channel_id: ID, title: "Raid", body: "appel", message: { id: "9", type: 3 } }, media)!;
  assert.equal(call.kind, "call");
  assert.equal(toNotification({ channel_id: "x" }, media), undefined);
});

test("outgoing messages are one bounded line", () => {
  assert.equal(cleanOutgoing("  salut\nça va ?\t "), "salut ça va ?");
  assert.equal(cleanOutgoing("a\u0007b"), "ab");
  assert.equal(cleanOutgoing("   "), undefined);
  assert.equal(cleanOutgoing(42), undefined);
  assert.equal(cleanOutgoing("x".repeat(3000))!.length, 2000);
});

test("places: a DM can be the pinned chat, never a favorite", () => {
  const dm = { id: ID, name: "Raid", guildId: "" };
  assert.deepEqual(parsePlaces({ chat: dm }).chat, { ...dm, guild: undefined, guildIcon: undefined });
  assert.deepEqual(parsePlaces({ favorites: [dm] }).favorites, []);
});

test("media registry only accepts Discord https hosts", () => {
  const media = new MediaRegistry(2);
  assert.equal(media.register("http://cdn.discordapp.com/x.png"), undefined);
  assert.equal(media.register("https://cdn.discordapp.com.evil.com/x.png"), undefined);
  assert.equal(media.register("not a url"), undefined);
  const a = media.register("https://cdn.discordapp.com/a.png")!;
  media.register("https://media.discordapp.net/b.png");
  media.register("https://images-ext-2.discordapp.net/c.png");
  assert.equal(media.get(a.split("/").pop()!), undefined, "oldest entry evicted");
  assert.ok(MEDIA_ROUTE_RE.test(a.replace("/m/discord", "")));
});

test("places: parsing, dedupe and recents", () => {
  const p = (id: string) => ({ id, name: `c${id}`, guildId: ID });
  const ids = ["111111111111111111", "222222222222222222", "333333333333333333"];
  const parsed = parsePlaces({ favorites: [p(ids[0]!), p(ids[0]!), { id: "x" }], recents: ids.map(p), chat: p(ids[1]!) });
  assert.deepEqual(parsed.favorites.map((f) => f.id), [ids[0]]);
  assert.equal(parsed.recents.length, 3);
  assert.equal(parsed.chat?.id, ids[1]);
  assert.deepEqual(parsePlaces(null), { favorites: [], recents: [], chat: null, pinnedGuilds: [], recentGuilds: [], dms: [], friends: [], quietChannels: [] });
  const recents = pushRecent(parsed.recents, p(ids[2]!));
  assert.deepEqual(recents.map((r) => r.id), [ids[2], ids[0], ids[1]]);
  let many = parsed.recents;
  for (let i = 0; i < 20; i++) many = pushRecent(many, p(String(400000000000000000n + BigInt(i))));
  assert.equal(many.length, MAX_RECENTS);
});

test("places: pinned servers and DMs are validated", () => {
  const other = "222222222222222222";
  const parsed = parsePlaces({
    pinnedGuilds: [ID, ID, "nope", other],
    dms: [
      { id: other, name: "Old", lastAt: 1, unread: 3, icon: "/m/discord/media/abc" },
      { id: ID, name: "New", lastAt: 5, unread: 500, preview: "salut" },
      { id: ID, name: "Dup", lastAt: 9 },
      { id: "x", name: "bad" },
    ],
  });
  assert.deepEqual(parsed.pinnedGuilds, [ID, other]);
  assert.deepEqual(
    parsed.dms.map((d) => [d.id, d.name, d.unread, d.icon]),
    [
      [ID, "New", 99, undefined],
      [other, "Old", 3, undefined],
    ],
  );
});

test("DMs: upsert keeps known fields, counts unread and sorts by activity", () => {
  const other = "222222222222222222";
  let dms = upsertDm([], { id: ID, name: "Raid", lastAt: 10, preview: "a", unread: "+1" });
  dms = upsertDm(dms, { id: other, name: "Bob", lastAt: 20, unread: "+1" });
  dms = upsertDm(dms, { id: ID, lastAt: 30, preview: "b", unread: "+1" });
  assert.deepEqual(
    dms.map((d) => [d.id, d.name, d.preview, d.unread]),
    [
      [ID, "Raid", "b", 2],
      [other, "Bob", undefined, 1],
    ],
  );
  dms = upsertDm(dms, { id: ID, unread: 0 });
  assert.equal(dms[0]!.unread, 0);
  assert.equal(dms[0]!.lastAt, 30, "an older update never moves the date back");
  // Unknown conversation without a name: ignored.
  assert.equal(upsertDm(dms, { id: "333333333333333333" }), dms);
});

test("DM peer is the last author who is not us", () => {
  const msg = (authorId: string, author: string) => toMessage({ id: authorId + author, author: { id: authorId, username: author }, content: "x" })!.message;
  assert.deepEqual(dmPeer([msg("1", "Bob"), msg(ID, "Me")], ID), { name: "Bob", icon: undefined });
  assert.equal(dmPeer([msg(ID, "Me")], ID), undefined);
});

test("user volume uses the Discord client's percentage scale", () => {
  assert.equal(amplitudeToPerceptual(100), 100);
  assert.equal(amplitudeToPerceptual(0), 0);
  assert.equal(amplitudeToPerceptual(800), 200);
  for (const p of [1, 10, 25, 50, 75, 100, 130, 160, 200]) assert.equal(amplitudeToPerceptual(perceptualToAmplitude(p)), p);
  // Measured in the Discord client: values just under 85 % show as 84 % (truncated).
  assert.equal(amplitudeToPerceptual(61.3), 84);
  assert.equal(amplitudeToPerceptual(61.5), 85);
  assert.equal(perceptualToAmplitude(50), 12.5);
});

test("system messages read like the Discord client", () => {
  const author = { id: ID, username: "raid", global_name: "Raid" };
  const base = { id: "999999999999999999", author, timestamp: "2026-01-01T10:00:00Z" };
  const call = toMessage({ ...base, type: 3, call: { participants: [ID], ended_timestamp: "2026-01-01T10:12:00Z" } }, undefined, undefined, ID)!;
  assert.deepEqual(call.message.system, { kind: "call", text: "Raid started a call that lasted 12 min." });
  const missed = toMessage({ ...base, type: 3, call: { participants: [ID] } }, undefined, undefined, "111111111111111111")!;
  assert.equal(missed.message.system?.text, "Missed call from Raid.");
  setLang("fr");
  try {
    assert.equal(toMessage({ ...base, type: 3, call: { participants: [ID] } }, undefined, undefined, "111111111111111111")!.message.system?.text, "Appel manqué de Raid.");
  } finally {
    setLang("en");
  }
  assert.equal(toMessage({ ...base, type: 7 })!.message.system?.kind, "join");
  assert.equal(toMessage({ ...base, type: 6 })!.message.system?.kind, "pin");
  assert.equal(toMessage({ ...base, type: 0, content: "salut" })!.message.system, undefined);
  assert.equal(toMessage({ ...base, type: 19, content: "re" })!.message.system, undefined);
});

test("group DMs are named after the other members and never take one member's avatar", () => {
  const me = "100000000000000001";
  const a = "100000000000000002";
  const b = "100000000000000003";
  assert.equal(groupName([{ id: me, name: "Moi" }, { id: a, name: "Lix" }, { id: b, name: "OcR" }, { id: a, name: "Lix" }], me), "Lix, OcR");
  assert.equal(groupName([{ id: me, name: "Moi" }], me), undefined);
  const many = ["A", "B", "C", "D", "E"].map((n, i) => ({ id: `20000000000000000${i}`, name: n }));
  assert.equal(groupName(many), "A, B, C +2");
  const icon = "/m/discord/avatars/100000000000000002/0123456789abcdef0123456789abcdef.png";
  let dms = upsertDm([], { id: ID, name: "Lix", icon, lastAt: 1 });
  assert.equal(dms[0]!.icon, icon);
  dms = upsertDm(dms, { id: ID, name: "Lix, OcR", group: true, lastAt: 2 });
  assert.equal(dms[0]!.icon, undefined);
  assert.equal(dms[0]!.group, true);
  // A later notification (title = sender) does not turn it back into a 1:1 DM.
  dms = upsertDm(dms, { id: ID, icon, lastAt: 3, unread: "+1" });
  assert.deepEqual([dms[0]!.name, dms[0]!.icon, dms[0]!.group, dms[0]!.unread], ["Lix, OcR", undefined, true, 1]);
  assert.equal(parsePlaces({ dms }).dms[0]!.group, true);
});

test("recent servers: most recent first, capped, migrated from recent channels", () => {
  const g = (i: number) => `30000000000000000${i}`;
  let recent: string[] = [];
  for (let i = 0; i < 10; i++) recent = pushRecentGuild(recent, g(i));
  assert.equal(recent.length, 8);
  assert.equal(recent[0], g(9));
  const same = pushRecentGuild(recent, g(9));
  assert.equal(same, recent);
  assert.deepEqual(pushRecentGuild(recent, g(5)).slice(0, 2), [g(5), g(9)]);
  assert.equal(pushRecentGuild(recent, "nope"), recent);
  const old = parsePlaces({ recents: [{ id: ID, name: "Général", guildId: g(1) }] });
  assert.deepEqual(old.recentGuilds, [g(1)]);
  assert.deepEqual(parsePlaces({ recentGuilds: [g(2), g(2), "x"] }).recentGuilds, [g(2)]);
});

test("favorites move by one place, clamped", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(moveById(list, "c", -1).map((x) => x.id), ["a", "c", "b"]);
  assert.deepEqual(moveById(list, "a", 1).map((x) => x.id), ["b", "a", "c"]);
  assert.deepEqual(moveById(list, "a", -5).map((x) => x.id), ["a", "b", "c"]);
  assert.equal(moveById(list, "a", -1), list);
  assert.equal(moveById(list, "zz", 1), list);
  assert.equal(moveById(list, "b", 0.5), list);
});

test("group roster from messages: authors and added people in, removed ones out", () => {
  const u = (n: number, name: string) => ({ id: `40000000000000000${n}`, username: name });
  const at = (s: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, s)).toISOString();
  const r = rosterFromMessages([
    { type: 2, author: u(1, "Raid"), mentions: [u(3, "Ghost")], timestamp: at(5) },
    { type: 0, author: u(3, "Ghost"), timestamp: at(1) },
    { type: 1, author: u(1, "Raid"), mentions: [u(4, "OcR")], timestamp: at(2) },
    { type: 0, author: u(2, "Lix"), timestamp: at(3) },
    { type: 2, author: u(4, "OcR"), mentions: [u(4, "OcR")], timestamp: at(6) },
  ]);
  assert.deepEqual(r.seen.map((m) => m.name).sort(), ["Lix", "Raid"]);
  assert.deepEqual(r.gone.sort(), [u(3, "").id, u(4, "").id].sort());
  const self = u(1, "").id;
  const merged = mergeMembers([], r.seen, self);
  assert.deepEqual(merged.map((m) => m.name), ["Lix"]);
  assert.equal(mergeMembers(merged, [{ id: u(2, "").id, name: "Lix" }], self), merged);
  assert.equal(mergeMembers(merged, [{ id: u(2, "").id, name: "Lix 2" }], self)[0]!.name, "Lix 2");
});
