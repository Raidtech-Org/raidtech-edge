# Touch tests

`edgecord.mjs` presses EdgeCord's screen with **real touch input** (a touch's click comes after the finger lifts, which
mouse tests and direct `click()` calls never show: in 1.5.0 the panel of a person closed as soon as it opened).

```powershell
node modules/build.mjs discord
pnpm test:touch                         # about a minute; the exit code is 1 if a check fails
node tools/touch-test/edgecord.mjs out  # also saves pictures of the main views, and one of each failed tap
```

It starts its own hub (port 47831, a temporary folder, no window on the Xeneon) with the built Edge and the made-up
content of [`tools/demos/fakes/discord-hub.js`](../demos/fakes/discord-hub.js), and a headless Microsoft Edge. The real
Discord, your settings and the hub you use are never touched. Any error in the page fails the run.

What it covers: tap, slow tap, hold and slide on someone in the call, by mouse, finger and keyboard; volume; favorite
friends (star, list, search); a channel's alerts; the voice alert and Join, in EdgeCord and in the island; the bell and
its clearing; direct messages; hiding the chat; nothing wider than its card at 2560 × 720, 720 × 2560, 1280 × 720 and
840 × 344.

Run it **before each EdgeCord release**. A new button gets its tap here, and its answer in the fake hub, in the same
commit.
