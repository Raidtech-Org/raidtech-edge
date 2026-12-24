import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import net from "node:net";
import path from "node:path";

/**
 * Minimal client for Discord's local RPC, over its IPC named pipe.
 *
 * Wire format: every frame is an 8-byte header (opcode, payload length; both int32 LE)
 * followed by a UTF-8 JSON payload. After the HANDSHAKE, Discord sends a DISPATCH/READY
 * frame; commands then carry a nonce and get exactly one reply with the same nonce.
 */
export const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 } as const;

export interface Frame {
  op: number;
  data: unknown;
}

export function encodeFrame(op: number, data: unknown): Buffer {
  const json = Buffer.from(JSON.stringify(data), "utf8");
  const header = Buffer.alloc(8);
  header.writeInt32LE(op, 0);
  header.writeInt32LE(json.length, 4);
  return Buffer.concat([header, json]);
}

/** Reassembles frames from arbitrary stream chunks. */
export class FrameDecoder {
  private buf: Buffer = Buffer.alloc(0);

  push(chunk: Buffer): Frame[] {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const frames: Frame[] = [];
    while (this.buf.length >= 8) {
      const op = this.buf.readInt32LE(0);
      const len = this.buf.readInt32LE(4);
      if (len < 0 || len > 16 * 1024 * 1024) throw new Error(`invalid frame length ${len}`);
      if (this.buf.length < 8 + len) break;
      const body = this.buf.subarray(8, 8 + len).toString("utf8");
      this.buf = this.buf.subarray(8 + len);
      frames.push({ op, data: body ? JSON.parse(body) : null });
    }
    return frames;
  }
}

export function pipePath(index: number): string {
  if (process.platform === "win32") return `\\\\?\\pipe\\discord-ipc-${index}`;
  const base = process.env.XDG_RUNTIME_DIR ?? process.env.TMPDIR ?? process.env.TMP ?? process.env.TEMP ?? "/tmp";
  return path.join(base, `discord-ipc-${index}`);
}

export class RpcError extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

interface RpcMessage {
  cmd: string;
  evt?: string | null;
  nonce?: string | null;
  data?: unknown;
  args?: unknown;
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };

function openSocket(file: string): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(file);
    socket.once("connect", () => {
      socket.off("error", reject);
      resolve(socket);
    });
    socket.once("error", reject);
  });
}

/**
 * Events: "dispatch" (evt: string, data: unknown) and "close" (reason: string).
 */
export class DiscordIpc extends EventEmitter {
  private decoder = new FrameDecoder();
  private pending = new Map<string, Pending>();
  private closed = false;
  private socket: net.Socket;
  /** Number of the pipe we are on: tells which Discord (stable, PTB, Canary) answered. */
  readonly pipe: number;

  private constructor(socket: net.Socket, pipe: number) {
    super();
    this.socket = socket;
    this.pipe = pipe;
  }

  /** Finds a running Discord client (pipes 0..9), performs the handshake and waits for READY. */
  static async connect(clientId: string, timeoutMs = 5000): Promise<DiscordIpc> {
    let socket: net.Socket | undefined;
    let pipe = 0;
    for (let i = 0; i < 10 && !socket; i++) {
      try {
        socket = await openSocket(pipePath(i));
        pipe = i;
      } catch {
        /* try the next pipe */
      }
    }
    if (!socket) throw new RpcError(-1, "Discord is not running");
    const ipc = new DiscordIpc(socket, pipe);
    return ipc.handshake(clientId, timeoutMs);
  }

  private handshake(clientId: string, timeoutMs: number): Promise<DiscordIpc> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail(new RpcError(-1, "Discord handshake timed out")), timeoutMs);
      const fail = (err: Error) => {
        clearTimeout(timer);
        this.off("dispatch", onDispatch);
        this.close();
        reject(err);
      };
      const onDispatch = (evt: string) => {
        if (evt !== "READY") return;
        clearTimeout(timer);
        this.off("close", onClose);
        resolve(this);
      };
      const onClose = (reason: string, code: number) => fail(new RpcError(code, reason));
      this.on("dispatch", onDispatch);
      this.once("close", onClose);

      this.socket.on("data", (chunk) => this.onData(chunk));
      this.socket.on("error", () => this.shutdown("pipe error", -1));
      this.socket.on("close", () => this.shutdown("Discord closed the connection", -1));
      this.socket.write(encodeFrame(OP.HANDSHAKE, { v: 1, client_id: clientId }));
    });
  }

  /** Sends a command and resolves with its `data` (rejects with RpcError on evt "ERROR"). */
  request<T = any>(cmd: string, args?: unknown, opts: { evt?: string; timeoutMs?: number } = {}): Promise<T> {
    if (this.closed) return Promise.reject(new RpcError(-1, "not connected"));
    const nonce = randomUUID();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(nonce);
        reject(new RpcError(-1, `${cmd} timed out`));
      }, opts.timeoutMs ?? 10_000);
      this.pending.set(nonce, { resolve: resolve as (v: unknown) => void, reject, timer });
      const msg: RpcMessage = { cmd, args: args ?? {}, nonce };
      if (opts.evt) msg.evt = opts.evt;
      this.socket.write(encodeFrame(OP.FRAME, msg));
    });
  }

  subscribe(evt: string, args?: unknown) {
    return this.request("SUBSCRIBE", args, { evt });
  }

  unsubscribe(evt: string, args?: unknown) {
    return this.request("UNSUBSCRIBE", args, { evt });
  }

  close() {
    if (this.closed) return;
    try {
      this.socket.write(encodeFrame(OP.CLOSE, {}));
    } catch {
      /* ignore */
    }
    this.socket.end();
    this.shutdown("closed", 0);
  }

  get isClosed() {
    return this.closed;
  }

  private onData(chunk: Buffer) {
    let frames: Frame[];
    try {
      frames = this.decoder.push(chunk);
    } catch (err) {
      this.socket.destroy();
      this.shutdown((err as Error).message, -1);
      return;
    }
    for (const frame of frames) {
      if (frame.op === OP.PING) {
        this.socket.write(encodeFrame(OP.PONG, frame.data));
      } else if (frame.op === OP.CLOSE) {
        const d = (frame.data ?? {}) as { code?: number; message?: string };
        this.socket.end();
        this.shutdown(d.message ?? "closed by Discord", d.code ?? -1);
      } else if (frame.op === OP.FRAME) {
        this.onMessage(frame.data as RpcMessage);
      }
    }
  }

  private onMessage(msg: RpcMessage) {
    if (msg.cmd === "DISPATCH") {
      this.emit("dispatch", msg.evt ?? "", msg.data);
      return;
    }
    const p = msg.nonce ? this.pending.get(msg.nonce) : undefined;
    if (!p) return;
    this.pending.delete(msg.nonce!);
    clearTimeout(p.timer);
    if (msg.evt === "ERROR") {
      const d = (msg.data ?? {}) as { code?: number; message?: string };
      p.reject(new RpcError(d.code ?? -1, d.message ?? `${msg.cmd} failed`));
    } else {
      p.resolve(msg.data);
    }
  }

  private shutdown(reason: string, code: number) {
    if (this.closed) return;
    this.closed = true;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new RpcError(code, reason));
    }
    this.pending.clear();
    this.emit("close", reason, code);
  }
}
