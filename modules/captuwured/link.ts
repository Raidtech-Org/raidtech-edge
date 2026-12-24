// The link with Captuwured: the named pipe it serves for the programs of the same Windows user, one JSON object per
// line. We ask (each request has an id, its answer too), it tells what changes.
import net from "node:net";
import { StringDecoder } from "node:string_decoder";
import { tr } from "../../apps/hub/src/i18n.ts";
import { ModuleError } from "../../apps/hub/src/module.ts";
import { PROTOCOL, type Answer, type LinkEvent, type LinkState, type Order } from "./types.ts";

export const PIPE = "\\\\.\\pipe\\captuwured";
export const RETRY_MS = 5000;
export const ANSWER_MS = 15_000;
/** A line longer than this is not one of Captuwured's (its largest picture is far below). */
const MAX_LINE = 16 * 1024 * 1024;
const EVENTS = new Set(["status", "saved", "failed", "not_enlarged", "library"]);

export interface LinkOptions {
  pipe: string;
  onState(state: LinkState): void;
  onEvent(event: LinkEvent): void;
  log: { info(...a: unknown[]): void; warn(...a: unknown[]): void };
}

interface Waiting {
  resolve(answer: Answer): void;
  reject(err: Error): void;
  timer: NodeJS.Timeout;
}

const closed = () => new ModuleError(tr("Captuwured is not running", "Captuwured n'est pas lancé"));
const tooNew = () =>
  new ModuleError(tr("Update this Edge to use this version of Captuwured", "Mets cet Edge à jour pour utiliser cette version de Captuwured"));

export function createLink({ pipe, onState, onEvent, log }: LinkOptions) {
  let state: LinkState = "closed";
  let sock: net.Socket | undefined;
  let retry: NodeJS.Timeout | undefined;
  let stopped = true;
  let lastId = 0;
  let factors: number[] = [];
  const waiting = new Map<number, Waiting>();

  function setState(next: LinkState) {
    if (state === next) return;
    state = next;
    onState(next);
  }

  function forget(err: Error) {
    for (const w of waiting.values()) {
      clearTimeout(w.timer);
      w.reject(err);
    }
    waiting.clear();
  }

  function onLine(line: string) {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    if (msg.event === "hello") {
      const known = msg.protocol === PROTOCOL;
      if (known) log.info(`connected to Captuwured ${String(msg.version)}`);
      else log.warn(`Captuwured ${String(msg.version)} speaks version ${String(msg.protocol)} of the link, this Edge ${PROTOCOL}`);
      factors = known && Array.isArray(msg.hotsample) ? msg.hotsample.filter((f): f is number => Number.isSafeInteger(f)) : [];
      setState(known ? "open" : "unsupported");
      return;
    }
    if (state !== "open") return;
    if (typeof msg.event === "string") {
      if (EVENTS.has(msg.event)) onEvent(msg as unknown as LinkEvent);
      return;
    }
    const w = waiting.get(msg.id as number);
    if (!w) return;
    waiting.delete(msg.id as number);
    clearTimeout(w.timer);
    const answer = msg as unknown as Answer;
    // The reason comes from Captuwured, in its own language.
    if (answer.ok) w.resolve(answer);
    else w.reject(new ModuleError(answer.error || tr("Captuwured refused", "Captuwured a refusé")));
  }

  function connect() {
    if (stopped || sock) return;
    const s = net.connect(pipe);
    sock = s;
    const utf8 = new StringDecoder("utf8");
    let rest = "";
    s.on("data", (chunk) => {
      if (sock !== s) return;
      const lines = (rest + utf8.write(chunk)).split("\n");
      rest = lines.pop()!;
      for (const line of lines) if (sock === s) onLine(line);
      if (rest.length > MAX_LINE) s.destroy();
    });
    s.on("error", () => {});
    s.on("close", () => {
      if (sock !== s) return;
      sock = undefined;
      if (state !== "closed") log.info("the link with Captuwured is closed");
      forget(closed());
      setState("closed");
      retry = setTimeout(connect, RETRY_MS);
    });
  }

  return {
    get state() {
      return state;
    },
    /** The factors of the enlarged screenshots, as told when the link opened. */
    get factors() {
      return factors;
    },
    start() {
      if (!stopped) return;
      stopped = false;
      connect();
    },
    stop() {
      stopped = true;
      clearTimeout(retry);
      const s = sock;
      sock = undefined;
      s?.destroy();
      forget(closed());
      state = "closed";
    },
    /** Rejects with the reason: refused by Captuwured, no link, no answer in 15 s. */
    request(order: Order): Promise<Answer> {
      if (state === "unsupported") return Promise.reject(tooNew());
      if (state !== "open" || !sock) return Promise.reject(closed());
      const id = ++lastId;
      const s = sock;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(new ModuleError(tr("No answer from Captuwured", "Pas de réponse de Captuwured")));
        }, ANSWER_MS);
        waiting.set(id, { resolve, reject, timer });
        s.write(JSON.stringify({ id, ...order }) + "\n");
      });
    },
  };
}

export type Link = ReturnType<typeof createLink>;
