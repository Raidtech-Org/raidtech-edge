/**
 * Who is in voice, over every server: Discord has no event for channels we are not in, so the hub goes round the
 * servers (see watchVoice in index.ts) and gives what it reads here. This part only keeps the last picture and says
 * what changed; it asks nothing itself.
 */

/** A voice channel, as the alerts and the friends list name it. */
export interface VoiceSpot {
  channelId: string;
  channel: string;
  guildId: string;
  guild?: string;
  guildIcon?: string;
}

export interface SeenPerson {
  id: string;
  name: string;
  avatar?: string;
  /** Every name they go by (account, display name, nickname), to search them. */
  names: string[];
}

export interface Room {
  spot: VoiceSpot;
  /** undefined: Discord did not answer for this channel, nothing is known about it this time. */
  people?: SeenPerson[];
}

export interface VoiceAlert {
  /** A favorite friend came to voice, or someone opened a favorite channel that was empty. */
  kind: "friend" | "channel";
  person: SeenPerson;
  spot: VoiceSpot;
}

/** Back within this time (moved, lost the connection, restarted Discord): not news. */
export const BACK_MS = 2 * 60_000;

export interface WatchFor {
  friends: ReadonlySet<string>;
  /** Favorite channels that alert. */
  channels: ReadonlySet<string>;
  selfId?: string;
  /** The channel we are in: we see who comes. */
  myChannel?: string;
  now?: number;
}

export class VoiceWatch {
  private people = new Map<string, { person: SeenPerson; spot: VoiceSpot }>();
  private leftAt = new Map<string, number>();
  private counts = new Map<string, number>();
  private emptiedAt = new Map<string, number>();
  /** Servers read at least once: the first time tells who was already there, not who just came. */
  private known = new Set<string>();

  /** Forgets everything (Discord closed, or nobody watched for a while): the next round is a first one. */
  reset() {
    this.people.clear();
    this.leftAt.clear();
    this.counts.clear();
    this.emptiedAt.clear();
    this.known.clear();
  }

  where(id: string): VoiceSpot | undefined {
    return this.people.get(id)?.spot;
  }

  person(id: string): SeenPerson | undefined {
    return this.people.get(id)?.person;
  }

  inChannel(channelId: string): SeenPerson[] {
    return [...this.people.values()].filter((p) => p.spot.channelId === channelId).map((p) => p.person);
  }

  everyone(): { person: SeenPerson; spot: VoiceSpot }[] {
    return [...this.people.values()];
  }

  /** What one server's voice channels hold now. Returns the alerts; `changed`: the friends who came, moved or left. */
  update(guildId: string, rooms: Room[], w: WatchFor): { alerts: VoiceAlert[]; changed: string[] } {
    const now = w.now ?? Date.now();
    const first = !this.known.has(guildId);
    this.known.add(guildId);
    const alerts: VoiceAlert[] = [];
    const changed: string[] = [];
    const here = new Set<string>();
    const unknown = new Set(rooms.filter((r) => !r.people).map((r) => r.spot.channelId));
    for (const [id, at] of this.leftAt) if (now - at > BACK_MS) this.leftAt.delete(id);

    for (const { spot, people } of rooms) {
      if (!people) continue;
      let told = false;
      for (const person of people) {
        here.add(person.id);
        const before = this.people.get(person.id);
        this.people.set(person.id, { person, spot });
        if (!w.friends.has(person.id) || person.id === w.selfId) continue;
        if (before?.spot.channelId !== spot.channelId) changed.push(person.id);
        if (before || first || this.leftAt.has(person.id) || spot.channelId === w.myChannel) continue;
        alerts.push({ kind: "friend", person, spot });
        told = true;
      }
      const was = this.counts.get(spot.channelId);
      this.counts.set(spot.channelId, people.length);
      if (was && !people.length) this.emptiedAt.set(spot.channelId, now);
      const opener = people.find((p) => p.id !== w.selfId);
      const emptied = this.emptiedAt.get(spot.channelId);
      if (told || first || was !== 0 || !opener || !w.channels.has(spot.channelId) || spot.channelId === w.myChannel) continue;
      if (emptied !== undefined && now - emptied < BACK_MS) continue;
      alerts.push({ kind: "channel", person: opener, spot });
    }

    for (const [id, p] of this.people) {
      if (p.spot.guildId !== guildId || here.has(id) || unknown.has(p.spot.channelId)) continue;
      this.people.delete(id);
      this.leftAt.set(id, now);
      if (w.friends.has(id)) changed.push(id);
    }
    return { alerts, changed };
  }

  /** Servers we left: nobody is seen there any more. Returns the friends who were. */
  keepOnly(guildIds: ReadonlySet<string>, friends: ReadonlySet<string>): string[] {
    const gone: string[] = [];
    for (const id of this.known) if (!guildIds.has(id)) this.known.delete(id);
    for (const [id, p] of this.people) {
      if (guildIds.has(p.spot.guildId)) continue;
      this.people.delete(id);
      if (friends.has(id)) gone.push(id);
    }
    return gone;
  }
}

/** For searching: no case, no accents. */
export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Best first: a name that starts with the text, then a word of it, then anywhere. 0: no match. */
export function matchRank(names: string[], query: string): number {
  const q = fold(query);
  if (!q) return 0;
  let best = 0;
  for (const n of names.map(fold)) best = Math.max(best, n.startsWith(q) ? 3 : n.includes(` ${q}`) ? 2 : n.includes(q) ? 1 : 0);
  return best;
}
