import { useEffect, useReducer, useRef, useState } from "preact/hooks";
import { DISCORD_ID, type DiscordState, type DiscordVolumeProfile } from "@raidtech/protocol";
import { hub } from "../../hub.ts";
import { tr } from "../../i18n.ts";
import { TrashIcon } from "../../icons.tsx";
import { useNav } from "../../shell/nav.ts";
import { Avatar, PencilIcon, Sheet, useDiscordCall } from "./parts.tsx";

const ignore = () => {};

/** Kept by the hub (the same on every screen); one copy for the call view and the sheet. */
let profiles: DiscordVolumeProfile[] = [];
const listeners = new Set<() => void>();
let started = false;

function load() {
  hub.request<DiscordVolumeProfile[]>(DISCORD_ID, "volume-profiles").then((p) => {
    profiles = Array.isArray(p) ? p : [];
    listeners.forEach((cb) => cb());
  }, ignore);
}

function useProfiles() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!started) {
      started = true;
      hub.on(DISCORD_ID, "volume-profiles-changed", load);
      hub.onStatus(() => hub.status === "online" && load());
    }
    const cb = () => bump(undefined);
    listeners.add(cb);
    load();
    return () => void listeners.delete(cb);
  }, []);
  return profiles;
}

/** Under the people in the call: one tap puts everyone's saved volume back. Nothing until a profile exists. */
export function ProfileBar({ state, onEdit }: { state: DiscordState; onEdit(): void }) {
  const list = useProfiles();
  const call = useDiscordCall();
  const { toast } = useNav();
  if (!list.length) return null;
  const apply = (p: DiscordVolumeProfile) => {
    const here = state.channel?.users.some((u) => p.people.some((x) => x.id === u.id));
    call("apply-volume-profile", { id: p.id }, 15_000).then(() => {
      if (!here) toast(tr("Nobody from this profile is here yet: their volume is set when they join", "Personne de ce profil n'est là : leur volume sera réglé à leur arrivée"));
    }, ignore);
  };
  return (
    <div class="dc-profiles" role="group" aria-label={tr("Volume profiles", "Profils de volume")}>
      {list.map((p) => (
        <button key={p.id} class={`dc-chip${state.volumeProfile === p.id ? " on" : ""}`} aria-pressed={state.volumeProfile === p.id} onClick={() => apply(p)}>
          {p.name}
        </button>
      ))}
      <button class="dc-icon-btn" onClick={onEdit} aria-label={tr("Edit the volume profiles", "Modifier les profils de volume")}>
        <PencilIcon />
      </button>
    </div>
  );
}

function Row({ p, inCall }: { p: DiscordVolumeProfile; inCall: boolean }) {
  const call = useDiscordCall();
  const { toast } = useNav();
  const [name, setName] = useState(p.name);
  /** Deleting asks once more, for a few seconds. */
  const [sure, setSure] = useState(false);
  const timer = useRef<number>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const rename = () => {
    const v = name.trim();
    if (!v) setName(p.name);
    else if (v !== p.name) call("save-volume-profile", { id: p.id, name: v }).catch(() => setName(p.name));
  };
  const remove = () => {
    if (sure) return void call("delete-volume-profile", { id: p.id }).catch(ignore);
    setSure(true);
    timer.current = window.setTimeout(() => setSure(false), 3000);
  };
  const n = p.people.length;
  return (
    <li class="dc-edit-row">
      <input
        class="dc-input"
        value={name}
        maxLength={24}
        aria-label={tr("Name", "Nom")}
        onInput={(e) => setName(e.currentTarget.value)}
        onBlur={rename}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <span class="dc-profile-people">
        <span class="dc-faces">
          {p.people.slice(0, 5).map((x) => (
            <Avatar key={x.id} src={x.avatar} name={x.name} />
          ))}
        </span>
        <small>{n === 1 ? tr("1 person", "1 personne") : tr(`${n} people`, `${n} personnes`)}</small>
      </span>
      <button
        class="dc-chip"
        disabled={!inCall}
        onClick={() => call("save-volume-profile", { id: p.id, capture: true }).then(() => toast(tr("Volumes saved", "Volumes enregistrés")), ignore)}
      >
        {tr("Save again", "Enregistrer à nouveau")}
      </button>
      {/* Confirmed by a second tap. ui-craft-detect-ignore-next-line */}
      <button class={`dc-chip${sure ? " danger" : " square"}`} onClick={remove} aria-label={tr(`Delete ${p.name}`, `Supprimer ${p.name}`)}>
        {sure ? tr("Delete?", "Supprimer ?") : <TrashIcon />}
      </button>
    </li>
  );
}

/** Saves the volumes of the call under a name; renames, saves again, deletes. */
export function ProfilesSheet({ state, onClose }: { state: DiscordState; onClose(): void }) {
  const list = useProfiles();
  const call = useDiscordCall();
  const inCall = !!state.channel?.users.some((u) => !u.self);
  const suggest = () => [tr("Game", "Jeu"), tr("Evening", "Soirée")].find((n) => !list.some((p) => p.name === n)) ?? "";
  const [typed, setTyped] = useState<string>();
  const name = typed ?? suggest();
  return (
    <Sheet title={tr("Volume profiles", "Profils de volume")} onClose={onClose} wide>
      <p class="dc-side-hint">
        {tr(
          "Saves the volume of each person in the call, and who is muted for you. One tap under the call puts it all back, also for those who join later.",
          "Enregistre le volume de chaque personne de l'appel, et qui est coupé pour toi. Un toucher sous l'appel remet tout, aussi pour ceux qui arrivent ensuite.",
        )}
      </p>
      {list.length > 0 && (
        <ul class="dc-edit-list">
          {list.map((p) => (
            <Row key={p.id} p={p} inCall={inCall} />
          ))}
        </ul>
      )}
      <form
        class="dc-edit-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) call("save-volume-profile", { name }).then(() => setTyped(undefined), ignore);
        }}
      >
        <input class="dc-input" value={name} maxLength={24} placeholder={tr("Name", "Nom")} aria-label={tr("Name of the new profile", "Nom du nouveau profil")} onInput={(e) => setTyped(e.currentTarget.value)} />
        <button type="submit" class="dc-chip strong" disabled={!inCall || !name.trim()}>
          {tr("Save the current volumes", "Enregistrer les volumes actuels")}
        </button>
      </form>
      {!inCall && <p class="dc-side-hint">{tr("Join a call with the people to save.", "Rejoins un appel avec les personnes à enregistrer.")}</p>}
    </Sheet>
  );
}
