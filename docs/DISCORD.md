# EdgeCord, the Discord Edge

Since Raidtech Edge Hub 0.10, the Discord Edge is installed from the **Store** on the Edge (Store → **EdgeCord** → Install;
it was called Discord before 1.1.0). Its page: [raidoudou/edgecord](https://github.com/raidoudou/edgecord). If you
had set it up before, the hub installs it by itself and keeps your settings.

From the Edge:
- the voice channel you are in, who is speaking, mute / deafen, hang up;
- mic and sound volume, voice activity / push to talk;
- per participant: volume for you (0–200 %) and "Mute for me"; **hold someone's picture** to mute them for you, hold
  again to hear them (your own picture: your mic);
- **volume profiles**: everyone's volume saved under a name, put back with one tap under the call;
- your **favorite** and **recent** channels (default page when not in a channel), all your servers and their channels, with who is inside;
- the voice channel's **chat**, or a text channel you pick, with Discord's formatting (bold, italic, code…), ||spoilers|| hidden until tapped, images, GIFs, links (opened on the PC), replies and reactions;
- **favorite friends**: star someone (their panel in a call, the list of a channel, or Channels → ★ → **Choose friends**) to
  see where they are in voice, join them, and be told when they come to voice on any server you share;
- **voice alerts**: also when someone opens one of your favorite channels (the bell on its card turns it off);
- camera, screen share, **soundboard** (star a sound: the first 4 favorites get a key under the big keys); microphone and output choice, noise suppression, echo cancellation, gain;
- **notifications**: DMs and mentions as pop-ups, 🔔 tab, **incoming call** banner (Answer / Decline), also in the island on the other modules;
- **send** a message (input bar + quick replies, edited with the pencil next to them);
- hold **Mic** to talk, hold **Leave** to hang up, **streamer mode** (blurs messages and names);
- **direct messages**: conversation list (bubble button in "Channels"), read and send;
- **pinned servers**: kept at the top of the servers menu (grid button); the left column shows recent servers;
- **system messages** in the chat (call started / missed with its length, join, pinned message, boost…);
- **hide the chat** (key in the chat's corner): the call takes the width, the chat becomes a tab; the key at the end of
  the header brings it back;
- **big chat** (⤢ button in the chat) and full images, full screen on tap;
- **streams**: in a call, the screen button next to the 🔔 opens the call in Discord on the PC, where you click a stream.

Favorites, favorite friends, recents, picked text channel, pinned servers and known DMs are kept in
`channels.json` (same folder as `discord.json`). If that file cannot be read, it is kept as `channels.json.broken`.

### Direct messages

Discord's RPC **does not list direct conversations**. The hub therefore remembers every conversation it sees:
DM or call notification (Discord window not in front), private call joined, conversation opened from the Edge.
The name comes from the notification or the other person's last message. A conversation can be removed from the
list (✕) without changing anything in Discord.

### Favorite friends and voice alerts

Discord tells an app nothing about the voice channels you are not in, and does not give it your friends list. The hub
therefore looks by itself: one server at a time (`GET_CHANNELS`, then `GET_CHANNEL` for each voice channel), all of them
in about 15 s, so an alert comes within some 15 s. It only looks while a Xeneon screen is connected and you have a favorite
friend or a favorite channel with its bell on. Only servers you share and channels you can see count.

- **A friend** alerts when they come to voice. Moving to another channel, or coming back within 2 minutes, does not.
- **A favorite channel** alerts when it was empty and someone opens it, not for each person after them.
- Nothing for the channel you are in, for yourself, or for who was already there when EdgeCord starts.

The alert stays 10 s, in EdgeCord or in the island, with **Join**. Settings → Options → **Voice alerts** turns them all off.

**Choose friends** lists the people from your calls, your conversations and your channels; its search also covers
everyone in voice right now on your servers. 100 friends at most.

### Per-person volume

The RPC value is not the percentage Discord shows. Measured on the client: shown = 100 × ∛(RPC value / 100)
(RPC 61.3 ↔ 84 %, rounded down like Discord). The hub converts both ways: the Edge shows the same percentage as Discord. The slider snaps to 100 %.

### Volume profiles

The pencil under the call, or Settings → **Volume profiles…**, saves the volume and "Mute for me" of each person in the
call under a name (8 at most). A tap on its name sets them again: the people in the call at once, those who join later
when they arrive. Each person is set once per call, so a volume changed by hand afterwards stays. "Save again" takes the
call's volumes into an existing profile; people who are not there keep theirs. Profiles are kept in
`volume-profiles.json` (same folder as `discord.json`), kept as `.broken` if it cannot be read.

### Streams

Discord does not expose a stream's picture through the RPC: it cannot be watched on the Edge. It does not even say who
streams: the voice states it sends have no `self_stream` (checked on the current client), so the "LIVE" badge on the
Edge only shows if a future version sends it. The screen button in the header opens the call in Discord, where you click
the stream.

With several Discord apps installed (stable, PTB, Canary), Windows gives `discord://` links to one of them, not always
the one in use. The hub therefore opens the link with the Discord that owns the pipe it is connected to, and falls back
to Windows only if that app cannot be found. Messages, camera, screen share and Decline use that same app's window.

### Sending messages

Discord's RPC has **no send command**. Like other Discord tools for Stream Deck / Edge, the hub:
1. opens the right channel in Discord (`SELECT_TEXT_CHANNEL`, official);
2. brings Discord to the front for a split second, sets aside a message you had started there, pastes the text and
   presses Enter;
3. puts back your unfinished message, the previous window and your clipboard, whatever it held (text, picture, files).

Limits: Discord must be open (if minimized, it is restored then minimized again); a game running **as administrator**
blocks typing; the hub checks that Discord really is in front before each key and gives up otherwise. If your unfinished message cannot be put back,
it stays in the clipboard and the Edge says so.

### Notifications

Discord only sends notifications (DMs, mentions, calls) when **its window is not in front**, and only the ones it would
show itself (server notification settings apply).
Answering a call uses `SELECT_VOICE_CHANNEL` on the private conversation (official, no keyboard).
RPC has no way to decline a call: **Decline** brings Discord in front for a moment, presses its own shortcut (`Esc`)
and gives the focus back, like sending a message.
Discord does not say when a caller gives up. While it rings, the hub asks every 1.5 s who is in that conversation's call
(`GET_CHANNEL`): once someone was seen there and nobody is left, the ringing stops. If Discord lists nobody from the
start, it stops after 45 s as before.
A conversation counts as read while its chat is on screen on the Edge, or once you answer: its notifications leave the 🔔 list. Discord itself
still shows it unread (RPC cannot mark messages as read).

**Clear all** in the 🔔 list empties it, the ✕ of a conversation clears only that one, and **Mark all as read** above the
direct messages clears theirs and leaves the mentions. Same limit: Discord keeps them unread until you open them there.

### Island

While you are in a voice channel and another module is on screen, a small black pill at the top shows the faces of the
people in the call (green ring: speaking), a mic key and hang up (hold). Tap the faces to open Discord. An incoming call
shows there too, with Answer / Decline. It grows for a moment when someone joins or leaves the channel (their face,
"joined" / "left"), tells when a favorite friend is in voice or a favorite channel opens (with Join), and shows DMs and mentions for a few seconds (tap: the conversation opens in the Discord module;
streamer mode hides who wrote and the text, and blurs a caller's name). With Raidtech Edge Hub 0.16 or later the hub draws it with the other Edges' islands: its
place, its motion and whether it shows at all follow the **Edge Islands** card of the control panel (tap the time at the
bottom of the dock).

## How it works

The hub connects to the Discord app's **local RPC** (named pipe `\\.\pipe\discord-ipc-0`): nothing goes through a
third-party server. It only exchanges the authorization code for a token with `discord.com`, and downloads avatars
from `cdn.discordapp.com` (cached in the module folder, served to the widget by the hub).

Discord reserves the RPC permissions (`rpc`, `rpc.voice.*`, `messages.read`, `rpc.notifications.read`,
`rpc.video.*`, `rpc.screenshare.*`) to the **owner of a developer application and its testers** (50 max). An
application shared by every Raidtech Edge user is therefore not possible without Discord's approval: **everyone creates
their own application** (2 minutes, free). Other community tools (Stream Deck plugins, overlays…) do the same.

## Setup (once)

1. Go to <https://discord.com/developers/applications> → **New Application**, name it (e.g. "Raidtech Edge").
2. **OAuth2** tab:
   - copy the **Client ID** and the **Client Secret** (*Reset Secret* if needed);
   - in **Redirects**, add `http://localhost` and save.
3. Right-click the Raidtech Edge Hub icon → **Discord settings…** and fill in:
   ```json
   {
     "clientId": "123456789012345678",
     "clientSecret": "your-secret",
     "redirectUri": "http://localhost"
   }
   ```
   (file: `%APPDATA%\RaidtechEdge\modules-data\discord\discord.json`). The hub reloads it by itself when saved.
4. On the Edge, open **Discord** → **Authorize in Discord**, then accept the window that opens in Discord.

The token is kept in `tokens.json` (same folder) and renewed automatically: authorization is only asked once. Without
a network the hub keeps it and tries again by itself; it is only dropped when Discord says it is no longer valid.
If you use another Discord account than the one owning the application, add it under the application's **App Testers**.

## Security

- `discord.json` and `tokens.json` stay on your PC, in your Windows profile. Do not share them.
- The widget never sees the secret or the token: it only receives the state (channel, participants, mic/sound).
- To revoke everything: Discord → Settings → **Authorized Apps** → remove the application, and delete `tokens.json`.

## What Discord does not provide (checked)

- **Sending a message**: no RPC command (hence the simulated typing above).
- **"You are talking while muted" warning**: Discord sends no speaking event while the mic is muted.
- **Voice channel status**: missing from the returned data.
- **Full profile** (bio, banner, roles): only name, nickname, avatar.
- **Presences / games**: only for your friends, with the `relationships.read` permission (to be tested).

Reading this information from the Discord client itself (account token, code injection) is against Discord's terms
and can get the account banned: the project does not do it.

## Protocol

See `DISCORD_ID` in [`packages/protocol/src/index.ts`](../packages/protocol/src/index.ts): every action and event is described there.
Images (avatars, icons, emojis, attachments, previews) go through the hub, which only relays Discord addresses
seen in messages; a link is only opened on the PC if it is in the message.

| `status` | Meaning |
|---|---|
| `unconfigured` | `discord.json` empty or incomplete |
| `offline` | Discord is not running (retried every 5 s) |
| `connecting` | connecting |
| `unauthorized` | connected, but not authorized yet (button on the Edge) |
| `authorizing` | authorization window open in Discord |
| `ready` | everything works |
| `error` | Client ID, Client Secret or redirect refused (the message says which one), or a request that failed (tried again by itself) |
