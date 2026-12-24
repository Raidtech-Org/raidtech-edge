// PC side of the Captuwured Edge: passes the orders of the Xeneon to Captuwured over its pipe, follows what it does
// and serves the pictures of the latest captures.
//
// The hub's HTTP routes can be read by any web page, and the ids of the captures can be guessed: the pictures are
// under a secret, new at each connection (the ids are only good for the Captuwured that gave them).
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tr } from "../../apps/hub/src/i18n.ts";
import { ModuleError, type HubModule, type ModuleContext } from "../../apps/hub/src/module.ts";
import { createLink, PIPE, type Link } from "./link.ts";
import { CAPTUWURED_ID, type CaptuwuredState, type LinkEvent, type LinkState } from "./types.ts";

const RECENT = 12;
/** A capture saved also changes the library: one reading for both. */
const RECENT_DELAY_MS = 150;
export const MAX_PICTURES = 48;
const PICTURE = /^\/([0-9a-f]{32})\/(thumb|large)\/(\d{1,15})\/(\d{1,20})$/;

const invalid = () => new ModuleError(tr("Invalid request", "Requête invalide"));
const secret = () => randomBytes(16).toString("hex");

export interface Options {
  /** CAPTUWURED_REMOTE_PIPE: another pipe, to test against a stand-in or a test build. */
  pipe?: string;
}

export function createCaptuwured({ pipe = process.env.CAPTUWURED_REMOTE_PIPE || PIPE }: Options = {}): HubModule {
  let ctx: ModuleContext;
  let link: Link;
  let token = secret();
  let state: Omit<CaptuwuredState, "pictures"> = { link: "closed", status: null, factors: [], recent: [] };
  let recentTimer: NodeJS.Timeout | undefined;
  /** The last ones asked, the oldest first. A failure is not kept. */
  const pictures = new Map<string, Promise<Buffer>>();

  const snapshot = (): CaptuwuredState => ({ ...state, pictures: `/m/${CAPTUWURED_ID}/${token}` });

  function set(change: Partial<typeof state>) {
    state = { ...state, ...change };
    ctx.broadcast("changed", snapshot());
  }

  function readRecent(delay = RECENT_DELAY_MS) {
    clearTimeout(recentTimer);
    recentTimer = setTimeout(() => {
      link.request({ do: "recent", count: RECENT }).then(
        (answer) => set({ recent: Array.isArray(answer.recent) ? answer.recent : [] }),
        (err) => ctx.log.warn("latest captures not read:", String(err)),
      );
    }, delay);
  }

  function onState(next: LinkState) {
    clearTimeout(recentTimer);
    pictures.clear();
    token = secret();
    set({ link: next, status: null, factors: next === "open" ? link.factors : [], recent: [] });
    if (next === "open") readRecent(0);
  }

  function onEvent(e: LinkEvent) {
    if (e.event === "status") {
      const { running, error, game, recording, seconds } = e;
      set({ status: { running, error, game, recording, seconds } });
    } else if (e.event === "saved") {
      const { media, kind, game, taken_at, duration_ms, favourite } = e;
      ctx.broadcast("saved", { media, kind, game, taken_at, duration_ms, favourite });
      readRecent();
    } else if (e.event === "failed") ctx.broadcast("failed", { message: e.message });
    else if (e.event === "not_enlarged") ctx.broadcast("not-enlarged", null);
    else readRecent();
  }

  function picture(size: string, media: number, taken: string): Promise<Buffer> {
    const key = `${size}/${media}/${taken}`;
    const known = pictures.get(key);
    if (known) {
      pictures.delete(key);
      pictures.set(key, known);
      return known;
    }
    const asked = link.request({ do: "thumb", media, large: size === "large" }).then((answer) => {
      if (typeof answer.jpeg !== "string") throw new Error("no picture in the answer");
      return Buffer.from(answer.jpeg, "base64");
    });
    pictures.set(key, asked);
    asked.catch(() => {
      if (pictures.get(key) === asked) pictures.delete(key);
    });
    if (pictures.size > MAX_PICTURES) pictures.delete(pictures.keys().next().value!);
    return asked;
  }

  return {
    info: { id: CAPTUWURED_ID, name: "Captuwured", version: "1.1.0" },

    start(context) {
      ctx = context;
      link = createLink({ pipe, onState, onEvent, log: ctx.log });
      link.start();
    },

    stop() {
      clearTimeout(recentTimer);
      link?.stop();
      pictures.clear();
    },

    async handle(action, payload) {
      const p = (payload ?? {}) as { on?: unknown; media?: unknown; factor?: unknown };
      switch (action) {
        case "state":
          return snapshot();
        case "clip":
        case "screenshot":
          await link.request({ do: action });
          return null;
        case "hotsample":
          if (!state.factors.includes(p.factor as number)) throw invalid();
          await link.request({ do: "hotsample", factor: p.factor as number });
          return null;
        case "recording":
          if (typeof p.on !== "boolean") throw invalid();
          await link.request({ do: "recording", on: p.on });
          return null;
        case "open":
          if (!Number.isSafeInteger(p.media)) throw invalid();
          await link.request({ do: "open", media: p.media as number });
          return null;
        default:
          throw new ModuleError(tr(`unknown action "${action}"`, `action inconnue « ${action} »`));
      }
    },

    async http(subPath: string, _req: IncomingMessage, res: ServerResponse) {
      const m = PICTURE.exec(subPath);
      if (!m || m[1] !== token) return false;
      let jpeg: Buffer;
      try {
        jpeg = await picture(m[2]!, Number(m[3]), m[4]!);
      } catch {
        return false;
      }
      res.writeHead(200, { "content-type": "image/jpeg", "content-length": jpeg.length, "cache-control": "private, max-age=3600" });
      res.end(jpeg);
      return true;
    },
  };
}

export default createCaptuwured;
