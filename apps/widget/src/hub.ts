import { UI_ID, type HubToWidget, type ModuleInfo, type RequestMessage, type UiLangPayload } from "@raidtech/protocol";
import { setLang, tr } from "./i18n.ts";

/**
 * Connection to the Raidtech Edge Hub running on the PC.
 * The URL is written literally (not built from HUB_PORT) because the iCUE CLI audits
 * WebSocket/fetch literals against the manifest's url permissions.
 */
export const HUB_HTTP = "http://localhost:47821";

export type HubStatus = "connecting" | "online" | "offline";

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: number };

class HubClient {
  status: HubStatus = "connecting";
  modules: ModuleInfo[] = [];
  hubVersion = "";

  private ws?: WebSocket;
  private seq = 0;
  private retry = 0;
  private pending = new Map<number, Pending>();
  private listeners = new Map<string, Set<(payload: unknown) => void>>();
  private statusListeners = new Set<() => void>();

  connect() {
    if (this.ws) return;
    this.setStatus(this.status === "online" ? "connecting" : this.status);
    const ws = new WebSocket("ws://localhost:47821");
    this.ws = ws;

    ws.onmessage = (ev) => {
      let msg: HubToWidget;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (msg.t === "hello") {
        // The hub restarted with another version (update): this UI came from the old one,
        // reload to get the new bundle it serves.
        if (this.hubVersion && msg.hubVersion !== this.hubVersion) {
          try {
            sessionStorage.setItem("raidtech:updated-from", this.hubVersion);
          } catch {
            /* ignore */
          }
          location.reload();
          return;
        }
        this.retry = 0;
        setLang(msg.lang);
        this.modules = msg.modules;
        this.hubVersion = msg.hubVersion;
        this.setStatus("online");
      } else if (msg.t === "res") {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.ok) p.resolve(msg.data);
        else p.reject(new Error(msg.error));
      } else if (msg.t === "evt") {
        if (msg.module === UI_ID && msg.event === "lang") setLang((msg.payload as UiLangPayload).lang);
        this.listeners.get(`${msg.module}:${msg.event}`)?.forEach((cb) => cb(msg.payload));
      }
    };

    ws.onclose = () => {
      this.ws = undefined;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error(tr("Hub disconnected", "Hub déconnecté")));
      }
      this.pending.clear();
      this.setStatus("offline");
      const delay = Math.min(1000 * 2 ** this.retry, 10_000);
      this.retry++;
      setTimeout(() => this.connect(), delay);
    };
  }

  hasModule(id: string) {
    return this.modules.some((m) => m.id === id);
  }

  request<T = unknown>(module: string, action: string, payload?: unknown, timeoutMs = 5000): Promise<T> {
    const ws = this.ws;
    if (!ws || this.status !== "online") return Promise.reject(new Error(tr("Hub offline", "Hub hors ligne")));
    const id = ++this.seq;
    const msg: RequestMessage = { t: "req", id, module, action, payload };
    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(tr("The hub is not responding", "Le hub ne répond pas")));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      ws.send(JSON.stringify(msg));
    });
  }

  on<T = unknown>(module: string, event: string, cb: (payload: T) => void): () => void {
    const key = `${module}:${event}`;
    let set = this.listeners.get(key);
    if (!set) this.listeners.set(key, (set = new Set()));
    set.add(cb as (p: unknown) => void);
    return () => set.delete(cb as (p: unknown) => void);
  }

  onStatus(cb: () => void): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }

  private setStatus(s: HubStatus) {
    this.status = s;
    this.statusListeners.forEach((cb) => cb());
  }
}

export const hub = new HubClient();
