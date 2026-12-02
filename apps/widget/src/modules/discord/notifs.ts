import type { DiscordNotification } from "@raidtech/protocol";

/** Discord titles a server mention "Author (#channel, Server)": split it. */
export function splitTitle(title: string): { author: string; place?: string } {
  const m = /^(.*?)\s*\((#[^,()]+),\s*([^()]+)\)\s*$/.exec(title);
  return m ? { author: m[1]!, place: `${m[2]} · ${m[3]}` } : { author: title };
}

export interface NotifGroup {
  channelId: string;
  /** Newest first. */
  items: DiscordNotification[];
  name: string;
}

/** Notifications grouped by conversation / channel, the most recent group first. */
export function groupNotifications(list: DiscordNotification[], dmName?: (channelId: string) => string | undefined): NotifGroup[] {
  const groups = new Map<string, NotifGroup>();
  for (const n of [...list].sort((a, b) => b.timestamp - a.timestamp)) {
    let g = groups.get(n.channelId);
    if (!g) {
      const { author, place } = splitTitle(n.title);
      g = { channelId: n.channelId, items: [], name: place ?? (n.direct ? (dmName?.(n.channelId) ?? author) : author) };
      groups.set(n.channelId, g);
    }
    g.items.push(n);
  }
  return [...groups.values()];
}
