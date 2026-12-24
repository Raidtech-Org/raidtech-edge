// Jellyfin MPV Shim on this PC: is it there, is it running, start it, show its window, close it, and the one line of its
// mpv.conf the direct link needs. Never reads its cred.json (the account's token).
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

export const PIPE = "\\\\.\\pipe\\raidtech-jellyfin-mpv";
/** The one MPV Shim opens itself for SVP. */
const SVP_PIPE = "\\\\.\\pipe\\mpvpipe";
const NOTE = "# Raidtech Edge: direct link with the Xeneon (speed, delays, chapters)";
const LINE = `input-ipc-server=${PIPE}`;

export const shimDir = () => process.env.RAIDTECH_SHIM_DIR || path.join(process.env.APPDATA ?? "", "jellyfin-mpv-shim");

export interface ShimConf {
  deviceId?: string;
  name?: string;
  svp: boolean;
  external: boolean;
}
export function readConf(dir: string): ShimConf {
  let c: Record<string, unknown> = {};
  try {
    const v: unknown = JSON.parse(fs.readFileSync(path.join(dir, "conf.json"), "utf8"));
    if (v && typeof v === "object") c = v as Record<string, unknown>;
  } catch {
    // never started yet
  }
  const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  return { deviceId: text(c.client_uuid), name: text(c.player_name), svp: c.svp_enable === true, external: c.mpv_ext === true };
}

// ---- The running copy ----

/** MPV Shim leaves a port and a word in instance.lock while it runs, so a second start can wake the first. */
function readLock(dir: string): { port: number; token: string } | undefined {
  try {
    const [port, token] = fs.readFileSync(path.join(dir, "instance.lock"), "utf8").split(/\r?\n/);
    const n = Number(port);
    return Number.isInteger(n) && n > 0 && n < 65_536 && token && /^[\w-]+$/.test(token) ? { port: n, token } : undefined;
  } catch {
    return undefined;
  }
}

/** Sends `text` to its port ("" : only looks whether it answers); resolves with what it says back. */
function talk(port: number, text: string, timeoutMs = 1500): Promise<string | undefined> {
  return new Promise((resolve) => {
    let got = "";
    let open = false;
    const socket = net.connect({ host: "127.0.0.1", port });
    const end = () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(open ? got : undefined);
    };
    const timer = setTimeout(end, timeoutMs);
    socket.on("connect", () => {
      open = true;
      if (text) socket.write(text);
      else end();
    });
    socket.on("data", (d) => {
      got += d.toString("utf8");
      if (got.includes("\n") || got.length > 1000) end();
    });
    socket.on("error", end);
    socket.on("close", end);
  });
}

export async function isRunning(dir: string): Promise<boolean> {
  const lock = readLock(dir);
  return !!lock && (await talk(lock.port, "")) !== undefined;
}

/** Shows its window, or closes it. False: it did not answer as MPV Shim does. */
export async function signal(dir: string, what: "show" | "stop"): Promise<boolean> {
  const lock = readLock(dir);
  if (!lock) return false;
  const said = await talk(lock.port, `JMS1${lock.token}${what === "stop" ? " STOP" : ""}\n`);
  return !!said?.startsWith("JMS1");
}

// ---- The program ----

const run = (file: string, args: string[]) =>
  new Promise<string>((resolve) => execFile(file, args, { windowsHide: true, timeout: 5000 }, (e, out) => resolve(e ? "" : out)));

const UNINSTALL = "Microsoft\\Windows\\CurrentVersion\\Uninstall\\{898D84F4-BAD5-4014-B224-6536BFAE0A31}_is1";
/** Its installer's folder, else a copy installed with pip. */
export async function findExe(): Promise<string | undefined> {
  if (process.platform !== "win32") return undefined;
  for (const root of ["HKLM\\SOFTWARE", "HKLM\\SOFTWARE\\WOW6432Node", "HKCU\\SOFTWARE"]) {
    const out = await run("reg.exe", ["query", `${root}\\${UNINSTALL}`, "/v", "InstallLocation"]);
    const folder = /InstallLocation\s+REG_SZ\s+(.+)/.exec(out)?.[1]?.trim();
    const exe = folder && path.join(folder, "run.exe");
    if (exe && fs.existsSync(exe)) return exe;
  }
  const found = (await run("where.exe", ["jellyfin-mpv-shim.exe"])).split(/\r?\n/)[0]?.trim();
  return found && fs.existsSync(found) ? found : undefined;
}

export function startExe(exe: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, [], { cwd: path.dirname(exe), detached: true, stdio: "ignore" });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

// ---- The direct link's line in mpv.conf ----

/** The pipe an mpv.conf opens. A `[profile]` section only counts when used: read up to the first one. */
export function readPipe(conf: string): string | undefined {
  let pipe: string | undefined;
  for (const raw of conf.replace(/^\ufeff/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("[")) break;
    const m = /^(?:--)?input-ipc-server\s*=\s*(.*)$/.exec(line);
    if (m) pipe = m[1]!.replace(/\s+#.*$/, "").replace(/^(["'])(.*)\1$/, "$2").trim() || undefined;
  }
  return pipe;
}
/** First, never last: the end of the file may belong to a profile. */
export function addLine(conf: string): string {
  const eol = conf.includes("\r\n") ? "\r\n" : "\n";
  const bom = conf.startsWith("\ufeff") ? "\ufeff" : "";
  return `${bom}${NOTE}${eol}${LINE}${eol}${conf.slice(bom.length)}`;
}
export const removeLine = (conf: string): string => {
  const eol = conf.includes("\r\n") ? "\r\n" : "\n";
  const bom = conf.startsWith("\ufeff") ? "\ufeff" : "";
  return (
    bom +
    conf
      .slice(bom.length)
      .split(eol)
      .filter((l) => l.trim() !== NOTE && l.trim() !== LINE)
      .join(eol)
  );
};

const confFile = (dir: string) => path.join(dir, "mpv.conf");
const readMpvConf = (dir: string): string => {
  try {
    return fs.readFileSync(confFile(dir), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw e;
  }
};
/** Where mpv can be reached, if anything set it up. */
export function pipeOf(dir: string, conf: ShimConf): string | undefined {
  if (conf.external) return undefined;
  if (conf.svp) return SVP_PIPE;
  try {
    return readPipe(readMpvConf(dir));
  } catch {
    return undefined;
  }
}

/** Adds or removes our line; the user's file is copied to mpv.conf.raidtech-backup before the first change. */
export function setLink(dir: string, on: boolean): void {
  const text = readMpvConf(dir);
  if (on && readPipe(text)) return;
  const next = on ? addLine(text) : removeLine(text);
  if (next === text) return;
  const file = confFile(dir);
  const backup = `${file}.raidtech-backup`;
  if (on && text && !fs.existsSync(backup)) fs.copyFileSync(file, backup);
  fs.writeFileSync(`${file}.raidtech-tmp`, next);
  fs.renameSync(`${file}.raidtech-tmp`, file);
}
