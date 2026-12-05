// Live raid data from the game: the named pipe ARC Raiders serves for Embark's Stream Deck plugin
// (\\.\pipe\arc-raiders, wire format in that plugin's protocol.md). The game takes one client at a time: while
// another one holds it (the Stream Deck plugin, RaidMate…) our connection waits until it is free.
import net from "node:net";
import type { ArcRaid } from "./types.ts";

/** RAIDTECH_ARC_PIPE: another pipe name, to test against a stand-in for the game. */
const PIPE = process.env.RAIDTECH_ARC_PIPE || "\\\\.\\pipe\\arc-raiders";

const T = { ActionEvent: 0x01, StatQuery: 0x02, StatStatus: 0x03, StatStatus16: 0x04, EmoteEvent: 0x05, EmoteSlot: 0x06, DialEvent: 0x07 } as const;
/** The photo camera's dial: adjusts what CameraLensMode selects. */
const DIAL_LENS = 0x01;

/** Stat id → field of ArcRaid.stats. */
const STATS: Record<number, keyof ArcRaid["stats"]> = {
  0x01: "health",
  0x02: "shield",
  0x03: "flashlight",
  0x04: "stamina",
  0x05: "encumbrance",
  0x06: "facing",
  0x07: "ammo",
  0x08: "ammoReserve",
  0x09: "inMatch",
  0x0a: "flashBlindness",
  0x0b: "playerStatus",
  0x0c: "pingAudience",
  0x0d: "emoteLoudness",
  0x0e: "partyVoice",
  0x0f: "partyOpen",
  0x10: "proximityVoice",
  0x11: "proximityOpen",
  0x12: "cameraActive",
  0x13: "cameraLens",
  0x14: "cameraAutoFocus",
  0x15: "cameraFocal",
  0x16: "cameraAperture",
  0x17: "cameraFocus",
  0x18: "hud",
};

/** What the Edge may ask: the hub decides the ids. */
export const ACTIONS = {
  flashlight: 0x02,
  map: 0x03,
  "ping-audience": 0x04,
  "emote-loudness": 0x05,
  "party-talk": 0x06,
  "proximity-talk": 0x07,
  inventory: 0x0b,
  hud: 0x0c,
  "camera-next": 0x08,
  "camera-prev": 0x09,
  "camera-autofocus": 0x0a,
} as const;
export type ArcAction = keyof typeof ACTIONS;

/** Connected but nothing after this long: the game did not take us, try again. */
const SILENT_MS = 4000;
/** Rounds per second at most for the Edge (the heading changes every ~10 ms while turning). */
const PUSH_MS = 80;
/** How long a tapped key stays down. */
const PRESS_MS = 100;

export interface GameLinkOptions {
  onChange(raid: ArcRaid): void;
  log: { info(...a: unknown[]): void; warn(...a: unknown[]): void };
}

export function emptyRaid(): ArcRaid {
  return { link: "closed", stats: {}, emotes: [] };
}

export function createGameLink({ onChange, log }: GameLinkOptions) {
  let raid = emptyRaid();
  let sock: net.Socket | undefined;
  let buf: Buffer = Buffer.alloc(0);
  let retry: NodeJS.Timeout | undefined;
  let silent: NodeJS.Timeout | undefined;
  let waitNote: NodeJS.Timeout | undefined;
  let pushTimer: NodeJS.Timeout | undefined;
  let delay = 2000;
  let stopped = true;
  /** Talk keys held down by the Edge, released if the link drops. */
  const held = new Set<number>();

  function push(now = false) {
    if (now) {
      clearTimeout(pushTimer);
      pushTimer = undefined;
      onChange(raid);
      return;
    }
    if (pushTimer) return;
    pushTimer = setTimeout(() => {
      pushTimer = undefined;
      onChange(raid);
    }, PUSH_MS);
  }

  function setLink(link: ArcRaid["link"]) {
    if (raid.link === link) return;
    raid = link === "open" ? { ...raid, link } : { link, stats: {}, emotes: [] };
    push(true);
  }

  function frame(type: number, p: Buffer) {
    if (type === T.StatStatus || type === T.StatStatus16) {
      const key = STATS[p[0]!];
      if (!key) return;
      const value = type === T.StatStatus16 ? (p.length >= 3 ? p.readUInt16LE(1) : undefined) : p[1];
      if (value === undefined || raid.stats[key] === value) return;
      raid = { ...raid, stats: { ...raid.stats, [key]: value } };
      // Entering / leaving a match, going down or taking the camera: at once, the rest a few times a second.
      push(key === "inMatch" || key === "playerStatus" || key === "cameraActive");
    } else if (type === T.EmoteSlot) {
      const i = p[0]!;
      if (i > 7) return;
      const emotes = raid.emotes.slice();
      while (emotes.length < 8) emotes.push(null);
      emotes[i] = p.length > 1 ? p.subarray(1).toString("utf8").slice(0, 60) : null;
      raid = { ...raid, emotes };
      push();
    }
  }

  function onData(d: Buffer) {
    clearTimeout(silent);
    if (raid.link !== "open") {
      log.info("connected to the game");
      delay = 2000;
      setLink("open");
    }
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    while (buf.length >= 2 && buf.length >= 2 + buf[1]!) {
      frame(buf[0]!, buf.subarray(2, 2 + buf[1]!));
      buf = buf.subarray(2 + buf[1]!);
    }
  }

  function connect() {
    clearTimeout(retry);
    if (stopped || sock) return;
    buf = Buffer.alloc(0);
    const s = net.connect(PIPE);
    sock = s;
    // While another client holds the pipe, Windows keeps us waiting: say so after a moment.
    waitNote = setTimeout(() => sock === s && raid.link === "closed" && setLink("busy"), 3000);
    s.on("connect", () => {
      clearTimeout(waitNote);
      // The game sends everything on connect; ask too, in case it doesn't.
      for (const id of Object.keys(STATS)) s.write(Buffer.from([T.StatQuery, 1, Number(id)]));
      silent = setTimeout(() => {
        log.warn("the game sent nothing: reconnecting");
        s.destroy();
      }, SILENT_MS);
    });
    s.on("data", onData);
    s.on("error", () => {});
    s.on("close", () => {
      clearTimeout(silent);
      clearTimeout(waitNote);
      if (sock !== s) return;
      sock = undefined;
      held.clear();
      if (raid.link === "open") log.info("game link closed");
      setLink("closed");
      if (stopped) return;
      retry = setTimeout(connect, delay);
      delay = Math.min(delay * 1.5, 8000);
    });
  }

  function send(bytes: number[]) {
    if (!sock || raid.link !== "open") return false;
    sock.write(Buffer.from(bytes));
    return true;
  }

  return {
    get raid() {
      return raid;
    },
    start() {
      if (!stopped) return;
      stopped = false;
      connect();
    },
    stop() {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(pushTimer);
      pushTimer = undefined;
      for (const id of held) send([T.ActionEvent, 2, id, 0]);
      held.clear();
      sock?.destroy();
      sock = undefined;
      raid = emptyRaid();
    },
    /** "press" = down then up (toggles, cycles); "down" / "up" for the talk keys held on the Edge. */
    action(name: ArcAction, phase: "press" | "down" | "up") {
      const id = ACTIONS[name];
      // The game reads keys once a frame: a release in the same frame as the press is lost.
      if (phase === "press") {
        if (!send([T.ActionEvent, 2, id, 1])) return false;
        setTimeout(() => send([T.ActionEvent, 2, id, 0]), PRESS_MS);
        return true;
      }
      if (phase === "down") held.add(id);
      else held.delete(id);
      return send([T.ActionEvent, 2, id, phase === "down" ? 1 : 0]);
    },
    emote(index: number) {
      return send([T.EmoteEvent, 1, index]);
    },
    /** Turns the camera's dial by `delta` notches (−128 to 127). */
    dial(delta: number) {
      return send([T.DialEvent, 2, DIAL_LENS, delta & 0xff]);
    },
  };
}
