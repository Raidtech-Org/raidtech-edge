# Créer un module

Un module a jusqu'à trois morceaux :

1. **Contrat** (optionnel mais conseillé) dans `packages/protocol/src/index.ts` : id, actions, événements, types.
2. **Partie hub** (si le module a besoin du PC) dans `apps/hub/src/modules/<id>/index.ts`.
3. **Vue widget** dans `apps/widget/src/modules/<id>/`, enregistrée dans `registry.ts`.

## Partie hub

```ts
import type { HubModule } from "../../module.ts";
import { ModuleError } from "../../module.ts";

export function createHelloModule(): HubModule {
  let ctx;
  return {
    info: { id: "hello", name: "Hello", version: "0.1.0" },
    start(context) { ctx = context; },                    // ctx.log, ctx.dir, ctx.broadcast(), ctx.clientCount()
    onClientsChanged(count) { /* démarrer/arrêter un polling */ },
    handle(action, payload) {
      if (action === "ping") return { pong: Date.now() };  // valeur renvoyée au widget
      throw new ModuleError(`unknown action "${action}"`); // erreur renvoyée au widget
    },
  };
}
```

Puis ajoute-le dans la liste de `apps/hub/src/main.ts`.

### Module externe (sans recompiler le hub)

Dépose un module ES dans `%APPDATA%\RaidtechEdge\modules\<nom>\index.js` dont l'export par défaut est un `HubModule` (ou une fonction qui en renvoie un). Il est chargé au démarrage du hub.

## Vue widget

```tsx
import { hub } from "../../hub.ts";
import { useHubEvent } from "../../hooks.ts";

export function HelloView() {
  const tick = useHubEvent<number>("hello", "tick");
  return <button onClick={() => hub.request("hello", "ping")}>Ping ({tick})</button>;
}
```

Dans `registry.ts` :

```ts
{ id: "hello", name: "Hello", icon: SomeIcon, hubModule: "hello", View: HelloView }
```

Avec `hubModule`, le shell affiche automatiquement un écran « lance Raidtech Edge Hub » tant que le module n'est pas disponible.

## Bonnes pratiques

- Cibles tactiles ≥ 64 px, retour visuel au tap (`:active`).
- Tailles en unités de conteneur (`cqh`, `cqw`, `cqmin`) : le widget doit marcher de 360 px à 2560 px, en horizontal et en vertical.
- Ne jamais faire exécuter au hub une commande ou un chemin venant du widget : le widget envoie des **identifiants**, le hub décide.
