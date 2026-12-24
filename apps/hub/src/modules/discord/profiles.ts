/** Volume profiles: the volume (and "mute for me") of each person, saved under a name and put back in one tap. */
import type { DiscordProfilePerson, DiscordVoiceUser, DiscordVolumeProfile } from "@raidtech/protocol";
import { clamp, isAvatarPath, isSnowflake } from "./state.ts";

export const MAX_PROFILES = 8;
export const MAX_PROFILE_PEOPLE = 200;

export function cleanProfileName(name: unknown): string | undefined {
  return (typeof name === "string" && name.replace(/\s+/g, " ").trim().slice(0, 24)) || undefined;
}

/** The people of a call as a profile keeps them (never ourselves: we have no volume). */
export function peopleOf(users: DiscordVoiceUser[]): DiscordProfilePerson[] {
  return users.filter((u) => !u.self).map((u) => ({ id: u.id, name: u.name, avatar: u.avatar, volume: u.volume, localMute: u.localMute }));
}

/** Saving again over a profile: the people here now get their new volume, those absent keep theirs. */
export function mergePeople(old: DiscordProfilePerson[], now: DiscordProfilePerson[]): DiscordProfilePerson[] {
  const here = new Set(now.map((p) => p.id));
  return [...now, ...old.filter((p) => !here.has(p.id))].slice(0, MAX_PROFILE_PEOPLE);
}

/** volume-profiles.json, whatever is in it. */
export function parseProfiles(raw: unknown): DiscordVolumeProfile[] {
  const seen = new Set<string>();
  const out: DiscordVolumeProfile[] = [];
  for (const v of Array.isArray(raw) ? raw : []) {
    const p = (v ?? {}) as Record<string, unknown>;
    const name = cleanProfileName(p.name);
    if (typeof p.id !== "string" || !p.id || seen.has(p.id) || !name) continue;
    seen.add(p.id);
    const people = (Array.isArray(p.people) ? p.people : []).flatMap((x): DiscordProfilePerson[] => {
      const q = (x ?? {}) as Record<string, unknown>;
      const volume = clamp(q.volume, 0, 200);
      if (!isSnowflake(q.id) || volume === undefined) return [];
      return [{ id: q.id, name: typeof q.name === "string" ? q.name.slice(0, 80) : "?", avatar: isAvatarPath(q.avatar) ? q.avatar : undefined, volume, localMute: q.localMute === true }];
    });
    out.push({ id: p.id, name, people: mergePeople([], people) });
  }
  return out.slice(0, MAX_PROFILES);
}
