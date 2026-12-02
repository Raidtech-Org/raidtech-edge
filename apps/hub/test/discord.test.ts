import assert from "node:assert/strict";
import { test } from "node:test";
import { FrameDecoder, OP, encodeFrame } from "../src/modules/discord/ipc.ts";
import {
  AVATAR_ROUTE_RE,
  avatarPath,
  defaultDiscordConfig,
  parseDiscordConfig,
  parseTokens,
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

test("tokens are bound to their application id", () => {
  const t = tokensFromResponse(ID, { access_token: "a", refresh_token: "r", expires_in: 10 }, 1000);
  assert.deepEqual(t, { clientId: ID, accessToken: "a", refreshToken: "r", expiresAt: 11_000 });
  assert.deepEqual(parseTokens(t, ID), t);
  assert.equal(parseTokens(t, "999999999999999999"), undefined);
  assert.throws(() => tokensFromResponse(ID, { error: "invalid_grant" }));
});

test("avatar paths are strictly validated", () => {
  assert.equal(avatarPath(ID, HASH), `/m/discord/avatars/${ID}/${HASH}.png`);
  assert.equal(avatarPath(ID, `a_${HASH}`), `/m/discord/avatars/${ID}/a_${HASH}.png`);
  assert.equal(avatarPath(ID, null), undefined);
  assert.equal(avatarPath(ID, "../../x"), undefined);
  assert.ok(AVATAR_ROUTE_RE.test(`/avatars/${ID}/${HASH}.png`));
  assert.ok(!AVATAR_ROUTE_RE.test(`/avatars/${ID}/../${HASH}.png`));
});

test("voice states map to widget users", () => {
  const u = toVoiceUser(
    {
      nick: null,
      user: { id: ID, username: "raid", global_name: "Raid", avatar: HASH },
      voice_state: { self_mute: true, self_deaf: false, mute: false, deaf: false, suppress: false },
    },
    true,
  );
  assert.deepEqual(u, { id: ID, name: "Raid", avatar: avatarPath(ID, HASH), speaking: true, mute: true, deaf: false });
  assert.equal(toVoiceUser({ nick: "Boss", user: { id: ID, username: "x" } }, false)?.name, "Boss");
  assert.equal(toVoiceUser({}, false), undefined);
});
