# Raidtech Edge

## Keep the docs up to date

The docs live in `README.md` and `docs/`. Any change that makes one of them wrong updates it **in the same commit**,
not later. Before committing, check which pages the change touches:

| Change | Page to update |
| --- | --- |
| Colors, type, spacing, radii, icons, motion, a shared component, the islands' look | `docs/DESIGN.md` |
| Hub, window on the Xeneon, WebSocket, protocol, update flow | `docs/ARCHITECTURE.md` |
| Module contract, `HubModule`, widget module API, `useIsland`, manifests | `docs/MODULES.md` |
| Media players, linking YouTube Music / Spotify | `docs/PLAYERS.md` |
| EdgeCord / Discord setup | `docs/DISCORD.md` |
| A feature shipped or planned | `docs/ROADMAP.md` |
| Anything a user sees: features, install, Edges list, screenshots | `README.md` |

Docs are written in English. A new UI follows `docs/DESIGN.md`; if it has to break a rule there, change the rule in the
same commit and say why.
