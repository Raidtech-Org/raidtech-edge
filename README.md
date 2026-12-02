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

1. Installe [Node.js](https://nodejs.org) 24 ou plus récent et [pnpm](https://pnpm.io).
2. Récupère le projet puis :
   ```powershell
   pnpm install
   pnpm hub
   ```
   Une icône apparaît dans la barre des tâches (zone de notification). Pour le lancer **sans fenêtre de console** :
   ```powershell
   pnpm hub:bg
   ```
   Clic droit sur l'icône : modifier les applications, configurer Discord, ouvrir le dossier de config, voir les journaux,
   **Démarrer avec Windows**, quitter. Le point de l'icône passe au vert quand le widget est connecté.
3. Construis le widget : `pnpm package` → `apps/widget/dist/raidtech-edge.icuewidget`.
4. Dans iCUE (5.47+), section Widgets du XENEON EDGE → **+** → choisis le fichier `.icuewidget`.

### Mises à jour

Le widget importé dans iCUE n'est qu'un **chargeur** : l'interface (`app.js`, `app.css`) est servie par le hub. Pour mettre à jour l'écran, il suffit de reconstruire (`pnpm build`, ou `pnpm dev` qui reconstruit à chaque sauvegarde) : le hub détecte le changement et l'Edge se recharge tout seul. Il ne faut réimporter le `.icuewidget` que si `apps/widget/static/` change (manifest, permissions, réglages iCUE).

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
