# Media module: linking YouTube Music and Spotify

The Media module works with any player Windows knows about (Spotify, YouTube Music, a browser tab, VLC…).
Two players can also be **linked** to the hub. Then:

- the volume bar under the player controls **the player's own volume**, not the Windows volume;
- the artwork comes from the player in full size.

A player that is not linked shows a small chip with an orange dot next to the volume bar.
Tap it to see what to do. Until then, the bar controls the PC's volume.

## YouTube Music (desktop app by th-ch)

1. In YouTube Music, open the **Plugins** menu and turn on **API Server**.
   Keep its default settings: port 26538, "Authorize at first request".
2. On the Edge, tap the YouTube Music chip, then **Link**.
3. YouTube Music asks on the PC whether to allow `raidtech-edge-hub`. Accept.

The hub keeps the access it was given in
`%APPDATA%\RaidtechEdge\modules-data\media\youtube-music.json`. Delete that file to unlink.

### Volume plugins

YouTube Music's **Precise volume** and **Exponential volume** plugins change the number its API
reports, so the hub adjusts for them:

- **Precise volume** saves the bar's exact value: the Edge shows it. It saves a move only when it
  is more than 4 away from the last saved value, so the Edge keeps a smaller change it made itself.
- **Exponential volume** makes the API report a lower volume (bar 50 → 20, 75 → 47): without
  Precise volume, the Edge turns that number back into the bar's value (less exact at low volume).

With both plugins on, YouTube Music itself gets out of step: its bar (moved by hand or from the
Edge) sets the volume through the Exponential curve, while Precise volume's mouse wheel starts from
the volume after the curve (bar at 65, one notch down: 33). The Edge can only move the bar, so it
cannot avoid this; turning off Exponential volume in YouTube Music does.

By default the hub follows what YouTube Music has turned on. To force one either way, tap the gear
at the top right of the Media module. Turning a switch back to what YouTube Music has returns it to
"followed". The choice is kept in `%APPDATA%\RaidtechEdge\modules-data\media\settings.json`.

## Spotify

Spotify only lets an app change its volume through its Web API. That takes a free "developer app" of your
own, made once.

1. Go to <https://developer.spotify.com/dashboard>, sign in, then click **Create app**.
   - Name and description: anything (e.g. "Raidtech Edge").
   - Redirect URI: `http://127.0.0.1:47821/m/media/spotify/callback`, then click **Add**.
   - APIs used: **Web API**.
2. Open the app's **Settings** and copy its **Client ID**. You do not need the Client secret.
3. On the PC, right-click the Raidtech Edge Hub icon in the taskbar, then **Spotify settings…**.
   Paste the Client ID between the quotes of `"clientId": ""` and save.
4. On the Edge, tap the Spotify chip, then **Link**. Spotify's sign-in page opens in the PC's browser.
   Accept, then close the page.

Changing the volume needs **Spotify Premium**. That is a rule of Spotify's API. Without Premium, the Edge
says so when you move the bar. Use the volume mixer panel instead.

The tokens are kept in `%APPDATA%\RaidtechEdge\modules-data\media\spotify-tokens.json`. Delete that file to
unlink.

## Queue and playlists

Once a player is linked, the queue button (a list with a play mark) under the player shows what comes next.

- **YouTube Music**: the whole queue. Tap a track to play it; tap × to remove it.
- **Spotify**: the track playing now and the next ones, read only (Spotify does not let other apps change its
  queue). The **Playlists** tab lists your playlists. Tap one to play it (Premium).
  Linked before version 0.7? Tap the Spotify chip and link it again: the playlists need a new permission.

YouTube Music's API Server does not give your playlists.

## Artwork

Windows only hands out small thumbnails. The hub looks for the full-size artwork of the current track:

1. from the player itself, when it is linked (YouTube Music, Spotify);
2. otherwise from a [Deezer](https://www.deezer.com) search with the title, the artist and the length.
   Only the same track is used.

The hub sends the title and the artist of each new track to Deezer. Videos and tracks that Deezer does not know
keep Windows' thumbnail.
