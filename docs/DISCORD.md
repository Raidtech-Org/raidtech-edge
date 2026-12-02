# Module Discord

Depuis l'Edge :
- le salon vocal où tu es, qui parle, couper micro / son, raccrocher ;
- volume micro et son, détection de la voix / appuyer pour parler ;
- par participant : volume pour toi (0–200 %) et « Couper pour moi » ;
- tes salons **favoris** et **récents** (page par défaut hors salon), tous tes serveurs et leurs salons, avec qui est dedans ;
- le **chat** du salon vocal, ou un salon textuel choisi, avec images, GIF, liens (ouverts sur le PC), réponses et réactions.

- caméra, partage d'écran, **soundboard** ; choix du micro et de la sortie, suppression du bruit, écho, gain ;
- **notifications** : messages privés et mentions en pop-up, onglet 🔔, bannière d'**appel entrant** (Répondre / Ignorer) ;
- **envoyer** un message (barre de saisie + réponses rapides) ;
- maintenir **Muet** pour parler, maintenir **Quitter** pour raccrocher, **mode streamer** (floute messages et noms) ;
- **messages privés** : liste des conversations (bouton bulle dans « Salons »), lecture et envoi ;
- **serveurs épinglés** : seuls ceux-là restent dans la colonne de gauche, les autres sont dans le menu (bouton grille) ;
- **messages système** dans le chat (appel démarré / manqué avec sa durée, arrivée, message épinglé, boost…) ;
- **chat en grand** (bouton ⤢ du chat) et images affichées en entier, en plein écran au toucher ;
- **streams** : badge « EN DIRECT » sur les personnes qui partagent leur écran, bouton pour l'ouvrir dans Discord sur le PC.

Favoris, récents, salon textuel choisi, serveurs épinglés et conversations privées connues sont gardés dans
`channels.json` (même dossier que `discord.json`).

### Messages privés

Le RPC de Discord **ne donne pas la liste des conversations privées**. Le hub mémorise donc chaque conversation qu'il voit
passer : notification de MP ou d'appel (fenêtre Discord pas au premier plan), appel privé rejoint, conversation ouverte depuis
l'Edge. Le nom vient de la notification ou du dernier message de l'autre personne. Une conversation peut être retirée de la
liste (✕) sans rien changer dans Discord.

### Volume par personne

La valeur du RPC n'est pas le pourcentage affiché par Discord. Mesuré sur le client : affiché = 100 × ∛(valeur RPC / 100)
(RPC 61,3 ↔ 84 %, arrondi à l'inférieur comme Discord). Le hub convertit dans les deux sens : l'Edge affiche le même pourcentage que Discord. Le curseur colle à 100 %.

### Streams

Discord n'expose pas l'image d'un stream par le RPC : impossible de le regarder sur l'Edge. Le badge « EN DIRECT » apparaît
si Discord envoie `self_stream` dans l'état vocal (versions récentes) ; « Regarder le stream sur le PC » ouvre le salon dans
Discord, où il reste à cliquer sur le stream.

### Envoi de messages

Le RPC de Discord n'a **aucune commande d'envoi**. Comme les autres outils Discord pour Stream Deck / Edge, le hub :
1. ouvre le bon salon dans Discord (`SELECT_TEXT_CHANNEL`, officiel) ;
2. met Discord au premier plan une fraction de seconde, colle le texte et appuie sur Entrée ;
3. remet la fenêtre d'avant et ton presse-papiers.

Limites : Discord doit être ouvert (s'il est réduit, il est restauré puis re-réduit) ; un jeu lancé **en administrateur**
bloque la saisie ; le hub vérifie que Discord est bien au premier plan avant de coller et abandonne sinon.

### Notifications

Discord n'envoie les notifications (MP, mentions, appels) que lorsque **sa fenêtre n'est pas au premier plan**, et
seulement celles qu'il afficherait lui-même (réglages de notification du serveur respectés).
Répondre à un appel utilise `SELECT_VOICE_CHANNEL` sur la conversation privée (officiel, sans clavier).

## Comment ça marche

Le hub se connecte au **RPC local** de l'application Discord (tube nommé `\\.\pipe\discord-ipc-0`) : rien ne passe par
un serveur tiers. Il échange juste le code d'autorisation contre un jeton auprès de `discord.com`, et télécharge les avatars
depuis `cdn.discordapp.com` (en cache dans le dossier du module, servis au widget par le hub).

Discord réserve les permissions du RPC (`rpc`, `rpc.voice.*`, `messages.read`, `rpc.notifications.read`,
`rpc.video.*`, `rpc.screenshare.*`) au **propriétaire d'une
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

## Ce que Discord ne fournit pas (vérifié)

- **Envoyer un message** : aucune commande RPC (d'où la saisie simulée ci-dessus).
- **Avertissement « tu parles alors que tu es muet »** : Discord n'envoie pas d'événement de parole quand le micro est coupé.
- **Statut d'un salon vocal** : absent des données renvoyées.
- **Profil complet** (bio, bannière, rôles) : seulement nom, pseudo, avatar.
- **Présences / jeux** : seulement pour tes amis, avec la permission `relationships.read` (à tester).

Lire ces infos dans le client Discord lui-même (jeton du compte, injection de code) est contraire aux conditions de Discord
et peut faire bannir le compte : le projet ne le fait pas.

## Protocole

Voir `DISCORD_ID` dans [`packages/protocol/src/index.ts`](../packages/protocol/src/index.ts) : toutes les actions et événements y sont décrits.
Les images (avatars, icônes, emojis, pièces jointes, aperçus) passent par le hub, qui ne relaie que des adresses Discord
vues dans les messages ; un lien n'est ouvert sur le PC que s'il figure dans le message.

| `status` | Signification |
|---|---|
| `unconfigured` | `discord.json` vide ou incomplet |
| `offline` | Discord n'est pas lancé (nouvel essai toutes les 5 s) |
| `connecting` | connexion en cours |
| `unauthorized` | connecté, mais pas encore autorisé (bouton sur l'Edge) |
| `authorizing` | fenêtre d'autorisation ouverte dans Discord |
| `ready` | tout fonctionne |
| `error` | ex. Client ID refusé par Discord |
