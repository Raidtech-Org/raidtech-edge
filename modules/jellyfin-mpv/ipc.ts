// mpv's JSON IPC over its named pipe: what it says (properties observed), and the few commands the Edge may send. The
// pipe takes any mpv command, "run" included: only the ones built here ever go through.
import net from "node:net";
import type { MpvAction, MpvState } from "./types.ts";

const OBSERVED = ["idle-active", "speed", "sub-delay", "audio-delay", "sub-scale", "chapter", "chapter-list", "width", "height", "video-format", "hwdec-current"] as const;
type Prop = (typeof OBSERVED)[number];
const MAX_LINE = 1_000_000;

const number = (v: unknown, otherwise: number) => (typeof v === "number" && Number.isFinite(v) ? v : otherwise);
const round = (v: number, step: number) => Math.round(v / step) * step;

export function toState(p: Partial<Record<Prop, unknown>>): MpvState {
  const list = Array.isArray(p["chapter-list"]) ? (p["chapter-list"] as { title?: unknown; time?: unknown }[]) : [];
  const chapter = number(p.chapter, -1);
  const codec = typeof p["video-format"] === "string" ? p["video-format"] : "";
  const hwdec = typeof p["hwdec-current"] === "string" && p["hwdec-current"] !== "no" ? p["hwdec-current"] : "";
  return {
    idle: p["idle-active"] === true,
    speed: round(number(p.speed, 1), 0.01),
    subDelay: Math.round(number(p["sub-delay"], 0) * 1000),
    audioDelay: Math.round(number(p["audio-delay"], 0) * 1000),
    subScale: round(number(p["sub-scale"], 1), 0.01),
    chapter: chapter >= 0 ? chapter : undefined,
    chapters: list.map((c, n) => ({ title: typeof c?.title === "string" && c.title ? c.title : `${n + 1}`, at: Math.round(number(c?.time, 0) * 1000) })),
    video: [p.width && p.height ? `${p.width} × ${p.height}` : "", codec, hwdec].filter(Boolean).join(" · ") || undefined,
  };
}

/** The mpv commands of an action; undefined: not one of ours, or a value out of place. */
export function toCommands(action: MpvAction, value: unknown): unknown[][] | undefined {
  const within = (min: number, max: number) => (typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : undefined);
  const set = (name: string, v: number | undefined) => (v === undefined ? undefined : [["set_property", name, v]]);
  switch (action) {
    case "speed":
      return set("speed", within(0.25, 4));
    case "sub-delay":
    case "audio-delay": {
      const v = within(-60_000, 60_000);
      return set(action, v === undefined ? undefined : v / 1000);
    }
    case "sub-scale":
      return set("sub-scale", within(0.3, 3));
    case "chapter": {
      const v = within(0, 10_000);
      return v === undefined || !Number.isInteger(v) ? undefined : set("chapter", v);
    }
    case "frame-step":
    case "frame-back-step":
      return [[action]];
    case "stats":
      return [["script-binding", "stats/display-stats-toggle"]];
    case "reset":
      return [
        ["set_property", "speed", 1],
        ["set_property", "sub-delay", 0],
        ["set_property", "audio-delay", 0],
        ["set_property", "sub-scale", 1],
      ];
    default:
      return undefined;
  }
}

export interface MpvIpc {
  send(command: unknown[]): Promise<void>;
  close(): void;
}

/** Connects to mpv; rejects when no mpv holds the pipe. `onChange` gets the state, `onClose` comes once. */
export function connectMpv(pipe: string, onChange: (s: MpvState) => void, onClose: () => void): Promise<MpvIpc> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(pipe);
    const props: Partial<Record<Prop, unknown>> = {};
    const waiting = new Map<number, { resolve(): void; reject(e: Error): void; timer: NodeJS.Timeout }>();
    let next = 1;
    let rest = "";
    let open = false;
    let told: NodeJS.Timeout | undefined;

    const end = () => {
      clearTimeout(told);
      for (const w of waiting.values()) {
        clearTimeout(w.timer);
        w.reject(new Error("mpv closed"));
      }
      waiting.clear();
    };
    // Several properties change at once (a file opens): told together.
    const tell = () => {
      told ??= setTimeout(() => {
        told = undefined;
        onChange(toState(props));
      }, 60);
    };
    const line = (text: string) => {
      let m: { event?: string; name?: string; data?: unknown; request_id?: number; error?: string };
      try {
        m = JSON.parse(text);
      } catch {
        return;
      }
      if (m.event === "property-change" && (OBSERVED as readonly string[]).includes(m.name ?? "")) {
        props[m.name as Prop] = m.data;
        tell();
      } else if (!m.event && typeof m.request_id === "number") {
        const w = waiting.get(m.request_id);
        if (!w) return;
        waiting.delete(m.request_id);
        clearTimeout(w.timer);
        if (m.error === "success") w.resolve();
        else w.reject(new Error(m.error ?? "mpv error"));
      }
    };
    const send = (command: unknown[]) =>
      new Promise<void>((ok, no) => {
        const id = next++;
        const timer = setTimeout(() => {
          waiting.delete(id);
          no(new Error("mpv does not answer"));
        }, 3000);
        waiting.set(id, { resolve: ok, reject: no, timer });
        socket.write(`${JSON.stringify({ command, request_id: id })}\n`);
      });

    socket.on("connect", () => {
      open = true;
      OBSERVED.forEach((name, n) => void send(["observe_property", n + 1, name]).catch(() => {}));
      resolve({
        send,
        close: () => socket.destroy(),
      });
    });
    socket.on("data", (d) => {
      rest += d.toString("utf8");
      const lines = rest.split("\n");
      rest = lines.pop() ?? "";
      if (rest.length > MAX_LINE) return void socket.destroy();
      lines.forEach((l) => l.trim() && line(l));
    });
    socket.on("error", (e) => {
      if (!open) reject(e);
    });
    socket.on("close", () => {
      end();
      if (open) onClose();
    });
  });
}
