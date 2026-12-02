# Module Discord

Affiche le salon vocal où tu es, qui parle, et permet de couper micro / son depuis l'Edge.

## Comment ça marche

Le hub se connecte au **RPC local** de l'application Discord (tube nommé `\\.\pipe\discord-ipc-0`) : rien ne passe par
un serveur tiers. Il échange juste le code d'autorisation contre un jeton auprès de `discord.com`, et télécharge les avatars
depuis `cdn.discordapp.com` (en cache dans le dossier du module, servis au widget par le hub).

Discord réserve les permissions vocales du RPC (`rpc`, `rpc.voice.read`, `rpc.voice.write`) au **propriétaire d'une
application développeur et à ses testeurs** (50 max). Une application partagée par tous les utilisateurs de Raidtech
Edge n'est donc pas possible sans validation de Discord : **chacun crée sa propre application** (2 minutes, gratuit).
C'est aussi ce que font les autres outils communautaires (plugins Stream Deck, overlays…).

## Configuration (une seule fois)

1. Va sur <https://discord.com/developers/applications> → **New Application**, nomme-la (ex. « Raidtech Edge »).
2. Onglet **OAuth2** :
   - copie le **Client ID** et le **Client Secret** (*Reset Secret* si besoin) ;
   - dans **Redirects**, ajoute `http://localhost` et enregistre.
3. Clic droit sur l'icône de Raidtech Edge Hub → **Configurer Discord…** et remplis :
   ```json
   {
     "clientId": "123456789012345678",
     "clientSecret": "ton-secret",
     "redirectUri": "http://localhost"
   }
   ```
   (fichier : `%APPDATA%\RaidtechEdge\modules-data\discord\discord.json`). Le hub le relit tout seul à l'enregistrement.
4. Sur l'Edge, ouvre **Discord** → **Autoriser dans Discord**, puis accepte la fenêtre qui s'ouvre dans Discord.

Le jeton est gardé dans `tokens.json` (même dossier) et renouvelé automatiquement : l'autorisation n'est demandée qu'une fois.
Si tu utilises un autre compte Discord que celui qui possède l'application, ajoute-le dans **App Testers** de l'application.

## Sécurité

- `discord.json` et `tokens.json` restent sur ton PC, dans ton profil Windows. Ne les partage pas.
- Le widget ne voit jamais le secret ni le jeton : il ne reçoit que l'état (salon, participants, micro/son).
- Pour tout révoquer : Discord → Paramètres → **Applications autorisées** → retire l'application, et supprime `tokens.json`.

## Protocole

Voir `DISCORD_ID` dans [`packages/protocol/src/index.ts`](../packages/protocol/src/index.ts) : actions `state`, `authorize`,
`mute`, `deafen` ; événement `state`.

| `status` | Signification |
|---|---|
| `unconfigured` | `discord.json` vide ou incomplet |
| `offline` | Discord n'est pas lancé (nouvel essai toutes les 5 s) |
| `connecting` | connexion en cours |
| `unauthorized` | connecté, mais pas encore autorisé (bouton sur l'Edge) |
| `authorizing` | fenêtre d'autorisation ouverte dans Discord |
| `ready` | tout fonctionne |
| `error` | ex. Client ID refusé par Discord |
