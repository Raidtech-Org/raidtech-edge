// EdgeCord's voice alerts: who came to voice over every server, and the search of people.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BACK_MS, VoiceWatch, matchRank, type Room, type WatchFor } from "../src/modules/discord/voicewatch.ts";

const person = (id: string) => ({ id, name: id, names: [id] });
const room = (guildId: string, channelId: string, ...people: string[]): Room => ({ spot: { channelId, channel: channelId, guildId }, people: people.map(person) });
const silent = (guildId: string, channelId: string): Room => ({ spot: { channelId, channel: channelId, guildId } });
const want = (o: Partial<WatchFor> = {}): WatchFor => ({ friends: new Set(["kenza"]), channels: new Set(["fav"]), selfId: "me", now: 0, ...o });
const said = (r: { alerts: { kind: string; person: { id: string }; spot: { channelId: string } }[] }) => r.alerts.map((a) => `${a.kind} ${a.person.id} ${a.spot.channelId}`);

test("a friend who comes to voice on any server is told once", () => {
  const w = new VoiceWatch();
  assert.deepEqual(said(w.update("a", [room("a", "a1")], want())), []);
  const r = w.update("a", [room("a", "a1", "kenza", "stranger")], want());
  assert.deepEqual(said(r), ["friend kenza a1"]);
  assert.deepEqual(r.changed, ["kenza"]);
  assert.equal(w.where("kenza")?.channelId, "a1");
  assert.deepEqual(said(w.update("a", [room("a", "a1", "kenza")], want())), []);
});

test("those already in voice when we start are known, not announced", () => {
  const w = new VoiceWatch();
  const r = w.update("a", [room("a", "a1", "kenza"), room("a", "fav", "milo")], want());
  assert.deepEqual(said(r), []);
  assert.deepEqual(r.changed, ["kenza"]);
});

test("moving is not news, in either order of the servers", () => {
  for (const order of [["a", "b"], ["b", "a"]]) {
    const w = new VoiceWatch();
    w.update("a", [room("a", "a1", "kenza")], want());
    w.update("b", [room("b", "b1")], want());
    const alerts = order.flatMap((g) => said(w.update(g, [g === "a" ? room("a", "a1") : room("b", "b1", "kenza")], want({ now: 1000 }))));
    assert.deepEqual(alerts, []);
    assert.equal(w.where("kenza")?.channelId, "b1");
  }
});

test("a short absence is not news, a long one is", () => {
  for (const [after, told] of [[BACK_MS - 1, []], [BACK_MS + 1, ["friend kenza a1"]]] as const) {
    const w = new VoiceWatch();
    w.update("a", [room("a", "a1", "kenza")], want());
    assert.deepEqual(w.update("a", [room("a", "a1")], want()).changed, ["kenza"]);
    assert.equal(w.where("kenza"), undefined);
    assert.deepEqual(said(w.update("a", [room("a", "a1", "kenza")], want({ now: after }))), told);
  }
});

test("a favorite channel is told when it opens, not at each arrival, nor for ourselves", () => {
  const w = new VoiceWatch();
  w.update("a", [room("a", "fav"), room("a", "other")], want());
  assert.deepEqual(said(w.update("a", [room("a", "fav", "me"), room("a", "other", "x")], want())), []);
  w.reset();
  w.update("a", [room("a", "fav")], want());
  assert.deepEqual(said(w.update("a", [room("a", "fav", "milo")], want())), ["channel milo fav"]);
  assert.deepEqual(said(w.update("a", [room("a", "fav", "milo", "jules")], want())), []);
  // A friend opening it: one alert, about them.
  w.reset();
  w.update("a", [room("a", "fav")], want());
  assert.deepEqual(said(w.update("a", [room("a", "fav", "kenza")], want())), ["friend kenza fav"]);
});

test("nothing about the channel we are in, and an unread channel changes nothing", () => {
  const w = new VoiceWatch();
  w.update("a", [room("a", "a1")], want());
  assert.deepEqual(said(w.update("a", [room("a", "a1", "kenza")], want({ myChannel: "a1" }))), []);
  assert.deepEqual(w.update("a", [silent("a", "a1")], want()).changed, []);
  assert.equal(w.where("kenza")?.channelId, "a1");
  assert.deepEqual(w.keepOnly(new Set(), new Set(["kenza"])), ["kenza"]);
});

test("search: accents and case ignored, the best names first", () => {
  assert.equal(matchRank(["Théo"], "THE"), 3);
  assert.equal(matchRank(["Big Kenza"], "ken"), 2);
  assert.equal(matchRank(["xXkenzaXx"], "ken"), 1);
  assert.equal(matchRank(["Milo"], "ken"), 0);
  assert.equal(matchRank(["Milo"], " "), 0);
});
