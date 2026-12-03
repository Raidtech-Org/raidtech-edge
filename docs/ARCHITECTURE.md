# Architecture

## Pourquoi deux programmes ?

Un widget iCUE est une page HTML/JS exécutée dans un Chromium intégré à iCUE (QtWebEngine). Il peut afficher, réagir au tactile (`"interactive": true`) et faire du `fetch`/WebSocket vers des hôtes déclarés dans `manifest.json`. Il **ne peut pas** lancer de programme, lire le système ni se connecter à Discord en local, et iCUE ne permet pas à un widget d'en ouvrir un autre.

D'où :

- **Un seul widget** qui contient toutes les vues (navigation interne).
- **Un compagnon PC** (le hub) qui expose des modules via `ws://localhost:47821`. C'est aussi le modèle des widgets Discord du marketplace (« bridge » local).

## Chargeur + interface servie par le hub

Le `.icuewidget` ne contient que `static/` : un `index.html` qui déclare les réglages iCUE et charge
`http://localhost:47821/m/ui/app.js` et `app.css`. Le bundle est produit dans `apps/widget/dist/ui` et servi
par le module hub `ui` (dossier modifiable avec `RAIDTECH_UI_DIR`). Quand ce dossier change, le hub envoie
l'événement `ui/changed` et chaque widget fait `location.reload()`.

Conséquences : mise à jour de l'interface sans réimport, et rechargement en direct sur l'Edge pendant le dev.

Le module `update` met à jour le hub lui-même depuis les releases GitHub du dépôt (asset `RaidtechEdgeHub.exe`,
URL limitée à `github.com/raidoudou/raidtech-edge/releases/download/`, taille et SHA-256 vérifiées). Il lance l'exe
téléchargé via `Start-Process` (hors de l'arbre de processus du hub, pour survivre au `taskkill /T` de l'installation),
qui arrête l'ancien hub, se copie et démarre la nouvelle version. Quand un widget reçoit un `hello` avec un
`hubVersion` différent de celui qu'il connaissait, il fait `location.reload()` pour charger l'interface du nouveau hub.
Si le hub est absent, le chargeur affiche « Raidtech Edge Hub non connecté » et réessaie toutes les 3 s.

## Arborescence

```
apps/
  widget/            widget iCUE (Preact + esbuild)
    static/          le chargeur iCUE : index.html, manifest.json, translation.json, icône
    src/shell/       dock, navigation, toasts, écran « hub absent »
    src/modules/     une vue par module + registry.ts
    src/hub.ts       client WebSocket (reconnexion auto, requêtes avec timeout, événements)
    dev/preview.html aperçu aux tailles de l'Edge (dev uniquement)
  hub/               compagnon PC (Node.js ≥ 24, TypeScript exécuté nativement)
    src/server.ts    HTTP + WebSocket, routage vers les modules, contrôle d'Origin
    src/modules/     modules intégrés (ui, update, launcher, system, discord)
    src/tray/        icône de barre des tâches : tray.ps1 (WinForms) piloté en JSON via stdin/stdout
    src/autostart.ts « Démarrer avec Windows » (clé HKCU\…\Run → conhost.exe --headless node main.ts)
packages/
  protocol/          types et constantes partagés
```

## Protocole

Trames JSON sur un WebSocket :

| Sens | Message | Rôle |
|---|---|---|
| hub → widget | `{ t: "hello", protocol, hubVersion, modules[] }` | à la connexion |
| widget → hub | `{ t: "req", id, module, action, payload? }` | requête |
| hub → widget | `{ t: "res", id, ok: true, data }` / `{ ..., ok: false, error }` | réponse |
| hub → widget | `{ t: "evt", module, event, payload }` | événement poussé |

Ressources HTTP : `GET /health`, et `GET /m/<module>/...` routé vers `HubModule.http()` (ex. icônes du lanceur).

## Contraintes iCUE à respecter

- `index.html` : le `<head>` est parsé en **XML strict** (balises vides auto-fermées `<meta ... />`). Le `<title>` est obligatoire.
- Les scripts sont chargés en script classique : bundle en **IIFE**, cible Chromium 130.
- Pas de `<style>` inline dans le `<head>` (le CLI le signale) : CSS du chargeur dans `static/styles/loader.css`.
- Chaque hôte réseau doit être déclaré dans `manifest.permissions` ; pour localhost le port est obligatoire → port **fixe** 47821.
- `icuewidget validate` vérifie tout ça ; `pnpm --filter @raidtech/widget validate`.

## Constaté sur l'appareil

- iCUE se connecte au hub avec l'en-tête `Origin: null` (accepté par `isAllowedOrigin`).
- iCUE peut ouvrir **deux** instances du widget en même temps (aperçu dans l'appli iCUE + écran de l'Edge) : le hub doit supporter plusieurs clients.
- Au moment de l'import, iCUE affiche la permission `localhost:47821` à l'utilisateur, qui peut la couper.

## Points encore inconnus

- Dimensions exactes en pixels de chacun des 8 layouts de l'Edge (l'aperçu dev utilise des approximations ; le CSS est entièrement adaptatif via container queries).
