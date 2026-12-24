import assert from "node:assert/strict";
import { test } from "node:test";
import { formatParts } from "../../widget/src/modules/discord/format.ts";
import { maskSpoilers, parseParts, toMessage, toNotification, MediaRegistry } from "../src/modules/discord/state.ts";

/** "b:bold" style summary of a message's runs. */
const show = (content: string) =>
  formatParts(parseParts(content)).map((r) => {
    const s = [r.bold && "b", r.italic && "i", r.underline && "u", r.strike && "s", r.code && "c", r.spoiler !== undefined && "x"].filter(Boolean).join("");
    const v = r.part.t === "emoji" ? r.part.name : r.part.v;
    return s ? `${s}:${v}` : v;
  });

test("Discord's formatting", () => {
  assert.deepEqual(show("a **b** *c* _d_ __e__ ~~f~~ `g`"), ["a ", "b:b", " ", "i:c", " ", "i:d", " ", "u:e", " ", "s:f", " ", "c:g"]);
  assert.deepEqual(show("***both*** **a *b* c**"), ["bi:both", " ", "b:a ", "bi:b", "b: c"]);
});

test("marks without their other half, or that mean nothing, stay as typed", () => {
  for (const s of ["2 * 3 * 4", "snake_case_name", "a ** b", "|| alone", "it's 5` long", "****", "¯\\_(ツ)_/¯"]) assert.equal(show(s).join(""), s.replace("\\_", "_"), s);
  assert.deepEqual(show("\\*not italic\\*"), ["*not italic*"]);
  assert.deepEqual(show("`**raw**`"), ["c:**raw**"]);
});

test("spoilers hide what they hold, links and marks included", () => {
  assert.deepEqual(show("end: ||he **dies** https://x.org|| ok"), ["end: ", "x:he ", "bx:dies", "x: ", "x:https://x.org||", " ok"].map((v) => v.replace("||", "")));
  const ids = formatParts(parseParts("||a|| ||b||")).map((r) => r.spoiler);
  assert.equal(new Set(ids.filter((x) => x !== undefined)).size, 2, "each one opens on its own");
});

test("previews never give a spoiler away", () => {
  assert.equal(maskSpoilers("he ||dies|| at ||the\nend||"), "he ▒▒▒▒ at ▒▒▒▒");
  const author = { id: "123456789012345678", username: "raid" };
  const first = toMessage({ id: "1", content: "||secret||", author })!.message;
  const reply = toMessage({ id: "2", type: 19, content: "wow", author, message_reference: { message_id: "1" } }, undefined, () => first)!.message;
  assert.equal(reply.reply?.text, "▒▒▒▒");
  assert.equal(toNotification({ channel_id: author.id, title: "Raid", body: "||secret||" }, new MediaRegistry())?.body, "▒▒▒▒");
});
