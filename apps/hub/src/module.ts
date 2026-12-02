import type { IncomingMessage, ServerResponse } from "node:http";
import type { ModuleInfo } from "@raidtech/protocol";
import type { Logger } from "./log.ts";

/** What the hub gives each module. */
export interface ModuleContext {
  log: Logger;
  /** Private writable folder for this module (config, cache). Created on demand. */
  dir: string;
  /** Push an event to every connected widget. */
  broadcast(event: string, payload: unknown): void;
  /** Number of widgets currently connected. */
  clientCount(): number;
}

/**
 * A hub module = the PC-side half of a feature (the widget holds the UI half).
 *
 * Built-in modules live in src/modules. Third-party modules are ES modules
 * dropped in <dataDir>/modules/<name>/index.js whose default export is a HubModule.
 */
export interface HubModule {
  info: ModuleInfo;
  start?(ctx: ModuleContext): void | Promise<void>;
  stop?(): void | Promise<void>;
  /** Handle a request from the widget. Throw to reply with an error. */
  handle(action: string, payload: unknown): unknown | Promise<unknown>;
  /** Called whenever the number of connected widgets changes. */
  onClientsChanged?(count: number): void;
  /**
   * Optional HTTP routes, mounted under /m/<module id>/. `subPath` starts with "/".
   * Return true if the request was handled.
   */
  http?(subPath: string, req: IncomingMessage, res: ServerResponse): boolean | Promise<boolean>;
}

export class ModuleError extends Error {}
