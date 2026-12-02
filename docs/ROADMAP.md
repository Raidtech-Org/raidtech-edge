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
- [x] Hub : exécutable unique (Node SEA) qui s'installe lui-même (par utilisateur, démarrage avec Windows, désinstallation), redémarrage automatique en cas de plantage
- [ ] Hub : icône et informations de version dans l'exe, signature de code
- [ ] Page de config du lanceur (ajout d'applis depuis le PC, glisser-déposer)

## v0.3 — Module Discord
- [x] Connexion au RPC local de Discord (application Discord développeur, OAuth local) — voir [DISCORD.md](DISCORD.md)
- [x] Salon vocal courant, qui parle, Mute / Deafen
- [x] Conditions de Discord : scopes vocaux RPC réservés au propriétaire de l'appli + testeurs → chaque utilisateur crée son application
- [x] Valider de bout en bout avec une vraie application (autorisation, salon, qui parle, mute/deafen)
- [x] Hub : le menu de l'icône de barre des tâches restait figé (lecture stdin bloquante dans tray.ps1)
- [x] Quitter le salon, volume par participant, liste des salons pour rejoindre
- [x] Favoris / récents, chat (images, liens, réponses, réactions), salon textuel épinglé
- [x] Interface façon Discord : barre des serveurs, liste des salons, appel, chat, contrôles
- [x] Caméra, partage d'écran, soundboard, périphériques audio, notifications, appel entrant, envoi de messages
- [x] Interface tactile agrandie (taille réglable : normale / grande / très grande), messages privés et groupes, serveurs récents dans la colonne, menu de tous les serveurs (épinglés en haut), streams, messages système, chat en grand
- [ ] Valider sur l'appareil : envoi, notifications, appel entrant, caméra / partage

## Ensuite (idées)
- Médias (lecture en cours, contrôles), mixeur de volume par application
- Températures CPU/GPU (via capteurs iCUE ou LibreHardwareMonitor)
- OBS, Spotify, météo, minuteurs
- CI GitHub Actions (tests + paquet `.icuewidget` en release)
