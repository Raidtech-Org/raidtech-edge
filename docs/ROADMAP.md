# Feuille de route

## v0.1 (fait)
- Monorepo pnpm : `widget`, `hub`, `protocol`
- Hub : WebSocket localhost, routage de modules, contrôle d'Origin, modules externes, tests
- Widget : shell (dock, navigation, reconnexion, toasts), adaptatif horizontal/vertical
- Modules : Accueil, Applications (lanceur + icônes Windows 256 px), Système (CPU/RAM)
- Paquet `.icuewidget` validé par le CLI officiel

## v0.2 — Validation sur l'appareil
- [x] Installer le widget sur le XENEON EDGE (import OK, connexion hub OK)
- [x] Vérifier le tactile (lancement d'applis depuis l'écran) et l'Origin envoyé par iCUE (`null`)
- [ ] Mesurer les 8 layouts, ajuster le CSS
- [x] Hub : icône de barre des tâches (menu, état de connexion), démarrage avec Windows, lancement sans console, journal fichier
- [x] Interface servie par le hub : mises à jour sans réimport, rechargement automatique
- [ ] Hub : exécutable unique (Node SEA) + installateur, pour ne plus dépendre de Node/pnpm
- [ ] Page de config du lanceur (ajout d'applis depuis le PC, glisser-déposer)

## v0.3 — Module Discord
- [ ] Connexion au RPC local de Discord (application Discord développeur, OAuth local)
- [ ] Salon vocal courant, qui parle, Mute / Deafen
- [ ] Vérifier les conditions de Discord pour les scopes vocaux en diffusion publique

## Ensuite (idées)
- Médias (lecture en cours, contrôles), mixeur de volume par application
- Températures CPU/GPU (via capteurs iCUE ou LibreHardwareMonitor)
- OBS, Spotify, météo, minuteurs
- CI GitHub Actions (tests + paquet `.icuewidget` en release)
