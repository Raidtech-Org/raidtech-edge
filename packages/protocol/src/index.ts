/**
 * Wire protocol between the XENEON EDGE widget and the Raidtech Edge Hub (PC companion).
 *
 * Transport: one WebSocket on ws://localhost:HUB_PORT, JSON text frames.
 * The same port also serves a few HTTP resources (e.g. launcher icons).
 *
 *   widget -> hub : RequestMessage   (expects exactly one ResponseMessage with the same id)
 *   hub -> widget : ResponseMessage
 *   hub -> widget : EventMessage     (pushed, no reply)
 *   hub -> widget : HelloMessage     (first frame after connect)
 */

export const PROTOCOL_VERSION = 1;

/** Fixed port. The iCUE manifest must declare it literally, so it is not configurable at runtime. */
export const HUB_PORT = 47821;

export interface ModuleInfo {
  /** Stable id, also used as the routing key in messages (e.g. "launcher"). */
  id: string;
  name: string;
  version: string;
}

export interface HelloMessage {
  t: "hello";
  protocol: number;
  hubVersion: string;
  modules: ModuleInfo[];
}

export interface RequestMessage<P = unknown> {
  t: "req";
  /** Client-chosen correlation id. */
  id: number;
  module: string;
  action: string;
  payload?: P;
}

export type ResponseMessage<D = unknown> =
  | { t: "res"; id: number; ok: true; data: D }
  | { t: "res"; id: number; ok: false; error: string };

export interface EventMessage<P = unknown> {
  t: "evt";
  module: string;
  event: string;
  payload: P;
}

export type HubToWidget = HelloMessage | ResponseMessage | EventMessage;
export type WidgetToHub = RequestMessage;

export function isRequest(value: unknown): value is RequestMessage {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    v.t === "req" &&
    typeof v.id === "number" &&
    Number.isFinite(v.id) &&
    typeof v.module === "string" &&
    typeof v.action === "string"
  );
}

// ---------------------------------------------------------------------------
// Built-in module contracts. Each module documents its actions/events here so
// both sides stay in sync. Third-party modules can define their own types.
// ---------------------------------------------------------------------------

// --- ui -------------------------------------------------------------------
// Serves the widget UI bundle over HTTP at /m/ui/app.js and /m/ui/app.css.
// action "version" -> { version: number }
// event  "changed" -> { version: number }   (bundle rebuilt: widgets reload)
export const UI_ID = "ui";

// --- launcher -------------------------------------------------------------
// action "list"   -> LauncherItem[]
// action "launch" (LauncherLaunchPayload) -> null
// event  "changed" -> LauncherItem[]   (config file edited on disk)
export const LAUNCHER_ID = "launcher";

export interface LauncherItem {
  id: string;
  label: string;
  /** Icon URL path on the hub HTTP server (e.g. "/icons/launcher/<id>.png"), if any. */
  icon?: string;
  /** Optional accent color for the tile (CSS color). */
  color?: string;
}

export interface LauncherLaunchPayload {
  id: string;
}

// --- system ---------------------------------------------------------------
// action "stats" -> SystemStats
// event  "stats" -> SystemStats   (pushed every couple of seconds)
export const SYSTEM_ID = "system";

export interface SystemStats {
  cpu: number; // 0..100
  memUsed: number; // bytes
  memTotal: number; // bytes
  uptime: number; // seconds
  hostname: string;
}
