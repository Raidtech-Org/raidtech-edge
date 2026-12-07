// Stands in for apps/widget/src/hub.ts in the island lab (build.mjs swaps the file): the same API, answered in the
// page from the lab's scenario instead of a WebSocket to Raidtech Edge Hub. Everything above it (the shell, the
// islands, the Edges and their stores) is the real code.
import type { ModuleInfo } from "@raidtech/protocol";

/** Pictures and styles are served next to the lab's page ("./lab/…", "./cosmetics/…"). */
export const HUB_HTTP = ".";

export type HubStatus = "connecting" | "online" | "offline";

type Handler = (module: string, action: string, payload: unknown) => unknown;

class LabHub {
  status: HubStatus = "connecting";
  modules: ModuleInfo[] = [];
  hubVersion = "lab";
  /** Answers requests: a value, or a thrown error for "the hub has nothing for this". */
  handler: Handler = () => {
    throw new Error("lab: no data");
  };
  private listeners = new Map<string, Set<(payload: unknown) => void>>();
  private statusListeners = new Set<() => void>();

  connect() {
    if (this.status === "online") return;
    this.status = "online";
    this.statusListeners.forEach((cb) => cb());
  }

  hasModule(id: string) {
    return this.modules.some((m) => m.id === id);
  }

  /** What was pushed and asked, in order (window.__labHub.log, to debug a scenario). */
  log: { at: number; module: string; event: string; payload: unknown }[] = [];

  request<T = unknown>(module: string, action: string, payload?: unknown): Promise<T> {
    this.log.push({ at: Math.round(performance.now()), module, event: `?${action}`, payload });
    try {
      const data = this.handler(module, action, payload);
      return new Promise<T>((resolve) => setTimeout(() => resolve(data as T), 0));
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error(String(e)));
    }
  }

  on<T = unknown>(module: string, event: string, cb: (payload: T) => void): () => void {
    const key = `${module}:${event}`;
    let set = this.listeners.get(key);
    if (!set) this.listeners.set(key, (set = new Set()));
    set.add(cb as (p: unknown) => void);
    return () => set.delete(cb as (p: unknown) => void);
  }

  /** Someone listens to this event (a store has started). */
  listening(module: string, event: string) {
    return (this.listeners.get(`${module}:${event}`)?.size ?? 0) > 0;
  }

  onStatus(cb: () => void): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }

  /** What the hub would push: a module's event. */
  emit(module: string, event: string, payload: unknown) {
    this.log.push({ at: Math.round(performance.now()), module, event, payload });
    this.listeners.get(`${module}:${event}`)?.forEach((cb) => cb(payload));
  }
}

export const hub = new LabHub();
(window as unknown as { __labHub: LabHub }).__labHub = hub;
