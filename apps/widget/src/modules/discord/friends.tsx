import { useEffect, useState } from "preact/hooks";
import type { DiscordFriend, DiscordState } from "@raidtech/protocol";
import { tr } from "../../i18n.ts";
import { HeadphonesIcon, PlusIcon, StarIcon } from "../../icons.tsx";
import { Avatar, Sheet, useDiscordCall } from "./parts.tsx";
import { useDiscord } from "./store.ts";

const ignore = () => {};

/** Star next to a person: we are told when they come to voice, on any server. */
export function FriendButton({ userId }: { userId: string }) {
  const { friends } = useDiscord();
  const call = useDiscordCall();
  const on = friends.some((f) => f.id === userId);
  return (
    <button
      class={`dc-star${on ? " on" : ""}`}
      aria-label={on ? tr("Remove from favorite friends", "Retirer des amis favoris") : tr("Add to favorite friends", "Ajouter aux amis favoris")}
      aria-pressed={on}
      onClick={(e) => {
        e.stopPropagation();
        call("friend", { userId, value: !on }).catch(ignore);
      }}
    >
      <StarIcon filled={on} />
    </button>
  );
}

const placeOf = (f: DiscordFriend) => (f.voice ? [f.voice.channel, f.voice.guild].filter(Boolean).join(" · ") : "");

/** A favorite friend in voice: where, and one tap to join them. */
function FriendCard({ f, state, onJoined }: { f: DiscordFriend; state: DiscordState; onJoined(): void }) {
  const call = useDiscordCall();
  const [joining, setJoining] = useState(false);
  const here = state.channel?.id === f.voice!.channelId;
  const join = () => {
    if (here) return onJoined();
    if (joining) return;
    setJoining(true);
    call("join", { channelId: f.voice!.channelId }, 20_000)
      .then(onJoined, ignore)
      .finally(() => setJoining(false));
  };
  return (
    <div class="dc-friend" role="button" onClick={join}>
      <Avatar src={f.avatar} name={f.name} />
      <span class="dc-friend-text">
        <strong>{f.name}</strong>
        <small>
          <HeadphonesIcon />
          <span>{placeOf(f)}</span>
        </small>
      </span>
      <span class={`dc-join${here ? " here" : ""}`}>{here ? tr("With you", "Avec toi") : joining ? tr("Joining…", "Connexion…") : tr("Join", "Rejoindre")}</span>
    </div>
  );
}

/** Opens the friends to pick from, beside the page's title. */
export function ChooseFriends({ onClick }: { onClick(): void }) {
  return (
    <button class="dc-chip dc-choose" onClick={onClick}>
      <PlusIcon />
      {tr("Choose friends", "Choisir des amis")}
    </button>
  );
}

/** Favorite friends on the favorites page: those in voice as cards, the others as one quiet line. */
export function FriendsSection({ state, onJoined }: { state: DiscordState; onJoined(): void }) {
  const { friends } = useDiscord();
  const inVoice = friends.filter((f) => f.voice);
  const others = friends.filter((f) => !f.voice);
  return (
    <section class="dc-friends-section">
      <h4 class="dc-cat">{tr("Friends", "Amis")}</h4>
      {friends.length === 0 && (
        <p class="dc-hint">{tr("Add your friends to be told when they join a voice channel, on any server.", "Ajoute tes amis pour être prévenu quand ils vont en vocal, sur n'importe quel serveur.")}</p>
      )}
      {inVoice.length > 0 && (
        <div class="dc-friends">
          {inVoice.map((f) => (
            <FriendCard key={f.id} f={f} state={state} onJoined={onJoined} />
          ))}
        </div>
      )}
      {others.length > 0 && (
        <div class="dc-friends-off">
          <span>{tr("Not in voice", "Pas en vocal")}</span>
          {others.map((f) => (
            <span key={f.id} class="dc-friend-off">
              <Avatar src={f.avatar} name={f.name} />
              <b>{f.name}</b>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

/** Pick the favorite friends: people already met, or a search over everyone in voice on every server. */
export function FriendsSheet({ onClose }: { onClose(): void }) {
  const { friends } = useDiscord();
  const call = useDiscordCall();
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<DiscordFriend[]>();
  /** Favorites when the sheet opened: a star taken off does not make its row jump away. */
  const [mine, setMine] = useState(friends);
  useEffect(() => setMine((m) => [...m, ...friends.filter((f) => !m.some((x) => x.id === f.id))]), [friends]);
  const q = query.trim();
  useEffect(() => {
    let alive = true;
    const t = setTimeout(
      () =>
        call<DiscordFriend[]>("people", q ? { query: q } : undefined, 20_000).then(
          (p) => alive && setPeople(p),
          () => alive && setPeople([]),
        ),
      q ? 300 : 0,
    );
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q]);

  const row = (p: DiscordFriend) => {
    const now = friends.find((f) => f.id === p.id) ?? p;
    return (
      <div key={p.id} class={`dc-member dc-friend-row${now.voice ? " in-call" : ""}`}>
        <Avatar src={now.avatar} name={now.name} />
        <span class="dc-friend-text">
          <strong>{now.name}</strong>
          <small>{now.voice ? placeOf(now) : tr("Not in voice", "Pas en vocal")}</small>
        </span>
        <FriendButton userId={p.id} />
      </div>
    );
  };
  const rest = people?.filter((p) => q || !mine.some((f) => f.id === p.id));
  return (
    <Sheet title={tr("Favorite friends", "Amis favoris")} onClose={onClose} wide>
      <input
        class="dc-search"
        type="search"
        value={query}
        maxLength={40}
        placeholder={tr("Search by name", "Chercher par nom")}
        aria-label={tr("Search by name", "Chercher par nom")}
        onInput={(e) => setQuery(e.currentTarget.value)}
      />
      {!q && mine.length > 0 && (
        <section>
          <h4 class="dc-cat">{tr("Your favorites", "Tes favoris")}</h4>
          <div class="dc-members">{mine.map(row)}</div>
        </section>
      )}
      <section>
        <h4 class="dc-cat">{q ? tr("Results", "Résultats") : tr("People you know", "Personnes que tu connais")}</h4>
        {!rest ? (
          <p class="dc-side-hint">{tr("Loading…", "Chargement…")}</p>
        ) : rest.length ? (
          <div class="dc-members">{rest.map(row)}</div>
        ) : (
          <p class="dc-side-hint">{q ? tr("Nobody by that name is in voice or in your conversations.", "Personne de ce nom n'est en vocal ni dans tes conversations.") : tr("Nobody yet.", "Personne pour l'instant.")}</p>
        )}
      </section>
      <p class="dc-side-hint">
        {tr(
          "Discord does not give apps your friends list. Shown here: the people in your calls, your conversations and your channels. The search also covers everyone in voice right now on your servers.",
          "Discord ne donne pas ta liste d'amis à ses applications. Tu vois ici les personnes de tes appels, de tes conversations et de tes salons. La recherche couvre aussi tous ceux qui sont en vocal en ce moment sur tes serveurs.",
        )}
      </p>
    </Sheet>
  );
}
