# Architecture

## Pourquoi deux programmes ?

Un widget iCUE est une page HTML/JS exécutée dans un Chromium intégré à iCUE (QtWebEngine). Il peut afficher, réagir au tactile (`"interactive": true`) et faire du `fetch`/WebSocket vers des hôtes déclarés dans `manifest.json`. Il **ne peut pas** lancer de programme, lire le système ni se connecter à Discord en local, et iCUE ne permet pas à un widget d'en ouvrir un autre.

D'où :

- **Un seul widget** qui contient toutes les vues (navigation interne).
- **Un compagnon PC** (le hub) qui expose des modules via `ws://localhost:47821`. C'est aussi le modèle des widgets Discord du marketplace (« bridge » local).

## Arborescence

```
apps/
  widget/            widget iCUE (Preact + esbuild)
    static/          index.html, manifest.json, translation.json, icône (copiés tels quels)
    src/shell/       dock, navigation, toasts, écran « hub absent »
    src/modules/     une vue par module + registry.ts
    src/hub.ts       client WebSocket (reconnexion auto, requêtes avec timeout, événements)
    dev/preview.html aperçu aux tailles de l'Edge (dev uniquement)
  hub/               compagnon PC (Node.js ≥ 24, TypeScript exécuté nativement)
    src/server.ts    HTTP + WebSocket, routage vers les modules, contrôle d'Origin
    src/modules/     modules intégrés (launcher, system)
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
- Chaque hôte réseau doit être déclaré dans `manifest.permissions` ; pour localhost le port est obligatoire → port **fixe** 47821.
- `icuewidget validate` vérifie tout ça ; `pnpm --filter @raidtech/widget validate`.

## Constaté sur l'appareil

- iCUE se connecte au hub avec l'en-tête `Origin: null` (accepté par `isAllowedOrigin`).
- iCUE peut ouvrir **deux** instances du widget en même temps (aperçu dans l'appli iCUE + écran de l'Edge) : le hub doit supporter plusieurs clients.
- Au moment de l'import, iCUE affiche la permission `localhost:47821` à l'utilisateur, qui peut la couper.

## Points encore inconnus

- Dimensions exactes en pixels de chacun des 8 layouts de l'Edge (l'aperçu dev utilise des approximations ; le CSS est entièrement adaptatif via container queries).
