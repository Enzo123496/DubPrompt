# DubPrompt

Studio musical dans le navigateur : on mélange des styles sur 8 pads
(« Dub techno » 70 % + « Jazz lo-fi » 30 %, ou n'importe quel texte), une IA compose
une boucle, et la musique évolue en direct avec des curseurs et un séquenceur 16 pas.

Inspiré de [Magenta RT](https://magenta.withgoogle.com/mrt2) (pads de styles mélangés en direct), d'[Endless Dub](https://xyzzyapps.github.io/endless_dub/) (musique générative
dans le navigateur) et de [Lyria RealTime](https://deepmind.google/models/lyria/lyria-realtime/)
(mélange de prompts pondérés).

Stack : Angular 22 + Tone.js + [butterchurn](https://github.com/jberg/butterchurn) + shaders [ISF](https://isf.video) + [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) (frontend), Express 5 + Gemini + MongoDB (backend).

## Lancer le projet

Prérequis : Node.js 22.22.3+, 24.15+ ou 26+ (exigé par Angular 22).

**Terminal 1, backend** (http://localhost:3000) :

```bash
cd backend
cp .env.example .env
npm install
npm start
```

La commande `cp` ne sert que la première fois. Remplissez ensuite `GEMINI_API_KEY` (et `MONGODB_URI` + `JWT_SECRET` pour les comptes) dans `backend/.env`.

**Terminal 2, frontend** (http://localhost:4200) :

```bash
cd frontend
npm install
npm start
```

Ouvrir http://localhost:4200, cliquer sur **▶ Play**, puis monter les curseurs des pads.

Raccourcis : **Espace** play/stop, **1 à 8** solo d'un pad, **V** variation, **T** tap tempo, **R** enregistrer,
**B** build-up → drop, **E** echo throw et **S** sirène (à maintenir),
**N** / **P** visuel MilkDrop suivant / précédent, **F** visuels en plein écran,
**M** mode scène (visuels plein écran + webcam + contrôle par les mains).

- Sans `GEMINI_API_KEY`, les recettes sont produites par le générateur local (25 genres, 10 ambiances).
- Sans `MONGODB_URI`, tout marche sauf les comptes et la sauvegarde des compositions.

## Mise en ligne (production)

En production, **un seul serveur Node** sert l'API et le site Angular compilé, à la même adresse
(pas de CORS ni de proxy). Depuis la racine du projet :

```bash
npm run build   # installe backend + frontend et compile Angular
npm start       # lance Express, qui sert /api et le site sur $PORT
```

Le fichier `render.yaml` décrit ce déploiement pour [Render](https://render.com) (Blueprint) :
build, démarrage, contrôle de santé sur `/api/health`, et redéploiement à chaque `git push`.
Les secrets (`MONGODB_URI`, `GEMINI_API_KEY`) se saisissent dans le tableau de bord, jamais dans Git.
Le site est servi en HTTPS, ce qui est obligatoire pour que le navigateur autorise la webcam (mode scène).

## Tests

Backend (22 tests node:test, sans MongoDB ni Gemini) :

```bash
cd backend
npm test
```

Frontend (56 tests Vitest, sans backend) :

```bash
cd frontend
npm test
```

Le fonctionnement détaillé est expliqué dans [RENDU.md](RENDU.md).
