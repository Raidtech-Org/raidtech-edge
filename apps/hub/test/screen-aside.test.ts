import assert from "node:assert/strict";
import { test } from "node:test";
import { createScreenAside } from "../src/screen/aside.ts";

function setup() {
  const aside = createScreenAside();
  const sent: boolean[] = [];
  const events: string[] = [];
  aside.api.onChange((s, r) => events.push(`${s.aside ? `aside:${s.owner}` : "back"}/${r}`));
  return { aside, sent, events, target: { setAside: (on: boolean) => sent.push(on) } };
}

test("aside: nothing to step aside without the hub's own window", () => {
  const { aside, events } = setup();
  assert.equal(aside.api.available(), false);
  assert.equal(aside.api.stepAside("cockpitswap"), false);
  assert.deepEqual(aside.api.state(), { aside: false });
  assert.deepEqual(events, []);
});

test("aside: steps aside for a module, back when it asks or on a swipe", () => {
  const { aside, sent, events, target } = setup();
  aside.attach(target);
  assert.equal(aside.api.stepAside("cockpitswap"), true);
  assert.equal(aside.api.stepAside("cockpitswap"), true, "asking twice changes nothing");
  assert.deepEqual(aside.api.state(), { aside: true, owner: "cockpitswap" });
  aside.api.comeBack("other");
  assert.equal(aside.api.state().aside, true, "another module cannot bring it back");
  aside.api.comeBack("cockpitswap");
  aside.api.stepAside("cockpitswap");
  aside.swiped();
  assert.deepEqual(sent, [true, false, true, false]); // after a swipe too, so the helper and the hub agree
  assert.deepEqual(events, ["aside:cockpitswap/module", "back/module", "aside:cockpitswap/module", "back/swipe"]);
});

test("aside: a restarted helper is stepped aside again, a closed one brings the window back", () => {
  const { aside, sent, events, target } = setup();
  aside.attach(target);
  aside.api.stepAside("cockpitswap");
  const again: boolean[] = [];
  aside.attach({ setAside: (on) => again.push(on) });
  assert.deepEqual(again, [true]);
  aside.attach(undefined);
  assert.deepEqual(aside.api.state(), { aside: false });
  assert.deepEqual(sent, [true]);
  assert.equal(events.at(-1), "back/screen");
});

test("aside: a listener that throws does not stop the others", () => {
  const { aside, events, target } = setup();
  aside.api.onChange(() => {
    throw new Error("boom");
  });
  aside.attach(target);
  aside.api.stepAside("x");
  assert.deepEqual(events, ["aside:x/module"]);
});
