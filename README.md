# Raidtech Edge

Écosystème **gratuit et open source** pour l'écran tactile **CORSAIR XENEON EDGE** : un seul widget iCUE qui sert de « super app » (accueil, lanceur d'applications, stats PC…) et un petit compagnon PC, **Raidtech Edge Hub**, qui fait ce qu'un widget ne peut pas faire seul (lancer des programmes, parler à Discord, lire le système…).

Tout est **modulaire** : chaque fonctionnalité est un module qu'on ajoute sans toucher au reste.

> Projet indépendant, non affilié à CORSAIR, Elgato ou Discord.

## Comment ça marche

```
┌──────────── XENEON EDGE (iCUE) ────────────┐        ┌──────────── PC ────────────┐
│  Widget « Raidtech Edge »                  │        │  Raidtech Edge Hub         │
│  ┌──────┐ ┌──────────────────────────────┐ │  WS    │  ┌──────────────────────┐  │
│  │ Dock │ │ Vue du module actif          │◄├────────┤► │ Modules : launcher,  │  │
│  └──────┘ └──────────────────────────────┘ │ :47821 │  │ system, (discord…)   │  │
└────────────────────────────────────────────┘        │  └──────────────────────┘  │
                                                      └────────────────────────────┘
```

- Le **widget** (`apps/widget`) est une page web (Preact) qui tourne dans iCUE. Il affiche et envoie les actions.
- **Raidtech Edge Hub** (`apps/hub`, l'app PC, appelée « le hub » dans la doc) écoute uniquement sur `localhost:47821` (WebSocket + HTTP pour les icônes).
- Le **protocole** (`packages/protocol`) définit les messages échangés.

Détails : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · Créer un module : [docs/MODULES.md](docs/MODULES.md) · Feuille de route : [docs/ROADMAP.md](docs/ROADMAP.md)

## Modules actuels

| Module | Ce qu'il fait |
|---|---|
| Accueil | Horloge, date, mini-stats, raccourcis vers les modules |
| Applications | Grille d'applis à lancer d'un tap (icônes Windows extraites automatiquement) |
| Discord | Salon vocal courant, qui parle, couper micro / son ([configuration](docs/DISCORD.md)) |
| Système | CPU, RAM, nom de la machine, uptime |

## Installation (utilisateur)

1. Lance **`RaidtechEdgeHub.exe`** (rien d'autre à installer, pas besoin de Node.js ni de droits administrateur).
   Il s'installe pour ton compte dans `%LOCALAPPDATA%\Programs\Raidtech Edge Hub`, s'ajoute au menu Démarrer et
   **démarre avec Windows**, puis tourne en arrière-plan. Pour mettre à jour : lance simplement le nouveau `.exe`.
   Pour le retirer : Paramètres Windows → Applications → **Raidtech Edge Hub** → Désinstaller (tes réglages sont gardés).
   - S'il plante, il redémarre tout seul (journaux : `%APPDATA%\RaidtechEdge\hub.log`).
   - L'exe n'est pas signé : Windows SmartScreen peut demander une confirmation (« Informations complémentaires » → « Exécuter quand même »).
   - `RaidtechEdgeHub.exe --portable` le lance là où il est, sans rien installer.
2. Une icône apparaît dans la zone de notification. Clic droit : modifier les applications, configurer Discord, ouvrir le
   dossier de config, voir les journaux, **Démarrer avec Windows**, quitter. Le point passe au vert quand le widget est connecté.
3. Construis le widget : `pnpm package` → `apps/widget/dist/raidtech-edge.icuewidget`.
4. Dans iCUE (5.47+), section Widgets du XENEON EDGE → **+** → choisis le fichier `.icuewidget`.

Construire l'exe depuis le code : `pnpm install` puis `pnpm hub:exe` → `apps/hub/dist/RaidtechEdgeHub.exe`
(Node.js 25.5+ requis pour construire, il est embarqué dans l'exe).

### Mises à jour

Le widget importé dans iCUE n'est qu'un **chargeur** : l'interface (`app.js`, `app.css`) est servie par le hub. Pour mettre à jour l'écran, il suffit de reconstruire (`pnpm build`, ou `pnpm dev` qui reconstruit à chaque sauvegarde) : le hub détecte le changement et l'Edge se recharge tout seul. Il ne faut réimporter le `.icuewidget` que si `apps/widget/static/` change (manifest, permissions, réglages iCUE).

**Mettre à jour Raidtech Edge Hub depuis l'Edge** : en bas du dock, l'heure est affichée à côté du point de statut du hub.
Touche-les pour ouvrir le panneau du hub (version, connexion) : « Rechercher une mise à jour » interroge la dernière
[release GitHub](https://github.com/raidoudou/raidtech-edge/releases) ; s'il y a plus récent, « Mettre à jour » télécharge
`RaidtechEdgeHub.exe`, vérifie son empreinte SHA-256, l'installe et redémarre le hub, puis l'Edge se recharge tout seul sur
la nouvelle interface. Le hub vérifie aussi tout seul (au démarrage puis toutes les 6 h) : un anneau autour du point signale
une version disponible. Fonctionne avec la copie installée ; en mode dev (`pnpm hub`) ou `--portable`, seule la vérification est possible.

Publier une version : monter `VERSION` dans `apps/hub/src/version.ts`, `pnpm hub:exe`, puis créer une release GitHub avec le
tag `vX.Y.Z` et le fichier `apps/hub/dist/RaidtechEdgeHub.exe` en pièce jointe (nom exact).

### Configurer le lanceur

Au premier démarrage, le hub crée
`%APPDATA%\RaidtechEdge\modules-data\launcher\launcher.json`. Modifie-le : le widget se met à jour tout seul.

```json
{
  "items": [
    { "id": "discord", "label": "Discord", "target": "discord://", "icon": "%LOCALAPPDATA%\\Discord\\app.ico", "color": "#5865f2" },
    { "id": "game", "label": "Mon jeu", "target": "D:\\Games\\Jeu\\jeu.exe", "args": ["-fullscreen"] }
  ]
}
```

`target` accepte un `.exe`, un raccourci `.lnk`, un dossier, un fichier ou une URI (`steam://…`, `ms-settings:`…). Les variables `%VAR%` sont remplacées.

## Développement

```powershell
pnpm hub     # lance le hub dans ce terminal (+ icône de barre des tâches ; --no-tray pour s'en passer)
pnpm hub:bg  # lance le hub en arrière-plan, sans console (journaux : %APPDATA%\RaidtechEdge\hub.log)
pnpm hub:exe # construit apps/hub/dist/RaidtechEdgeHub.exe (hub + UI embarqués, installeur intégré)
pnpm dev     # reconstruit l'UI à chaque sauvegarde → l'Edge se recharge ; aperçu : http://localhost:5173/widget/preview.html
pnpm test    # tests du hub
pnpm typecheck
pnpm package # construit et empaquette le .icuewidget (CLI officiel icuewidget-cli)
```

Le CLI officiel s'installe avec `npm install -g icuewidget-cli`.

## Sécurité

- Le hub n'écoute que sur la boucle locale (`127.0.0.1` / `::1`).
- Les connexions WebSocket venant d'un site web (Origin `http(s)://…` autre que `localhost`) sont refusées.
- Le widget ne peut lancer **que** les entrées de ton `launcher.json`, par identifiant : il n'envoie jamais de chemin.
- Les modules tiers (`%APPDATA%\RaidtechEdge\modules\`) tournent avec les droits du hub : n'installe que du code de confiance.

## Licence

[MIT](LICENSE)
