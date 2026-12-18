# DubPrompt — rendu et explications

Ce document explique **tout** le projet : ce qu'il fait, comment il est construit,
et pourquoi chaque choix a été fait. Il est écrit pour que chaque membre du binôme
puisse le présenter et répondre aux questions à l'oral.

---

## 1. Ce que fait l'application

1. L'utilisateur clique sur **▶ Play** : la musique démarre.
2. Il voit **8 pads de styles**, comme dans la démo Magenta RT (PromptDJ). Chaque pad a
   un texte modifiable (« Dub techno », « Afrobeat »… ou n'importe quoi d'autre) et un
   **curseur de poids**. La musique est le **mélange** des pads actifs.
3. **Mode live :** bouger un curseur fait évoluer la musique presque aussitôt. Le
   changement tombe **au début de la mesure suivante**, pour rester en rythme.
4. **✦ Nouvelle composition** (ou **✦ Composer avec Gemini** si une clé est configurée) :
   nouvelle graine de hasard, donc une nouvelle musique avec les mêmes styles. La tonalité,
   le tempo, les rythmes, les **instruments** et la mélodie changent.
5. **Réglages en direct :** tonalité, gamme (10 au choix), batterie, basse, accords,
   mélodie, tempo, densité, brillance, swing, écho, réverbération.
6. **Séquenceur** pour voir et modifier les rythmes, plus une piste de basse et une de mélodie.
7. **Variation** mute un peu la boucle. **Évolution auto** la fait muter toute seule
   toutes les 4 mesures, comme Endless Dub.
8. **Mes compositions** : chacun crée un compte, puis enregistre ses compositions dans MongoDB,
   les recharge, les met à jour ou les supprime. Personne ne voit celles des autres.

### Lien avec les projets de référence

| Référence | Ce qu'on en a repris | Ce qu'on n'a pas repris, et pourquoi |
|---|---|---|
| **Magenta RT / PromptDJ** | La **grille de pads de styles** avec des curseurs, et la musique qui **évolue en direct** quand on mélange. | La génération de l'**audio** par un réseau de neurones : il faut un gros GPU. |
| **Lyria RealTime** | Les **prompts pondérés** et les mêmes réglages en direct : BPM, densité, brillance, tonalité, gamme. | Le flux d'audio brut par WebSocket, qui demande un relais serveur et une gestion de tampon : trop complexe pour 2 h par semaine. |
| **Endless Dub** | Musique **synthétisée dans le navigateur** (Web Audio), motifs sur 16 pas, accords qui changent à chaque mesure, effets dub, **évolution automatique**. | Le moteur Csound. |

**L'idée centrale :** l'IA ne produit pas le son. Elle produit une **partition**
(la « recette » : rythmes, notes, instruments, effets), que le navigateur joue avec
des synthétiseurs. C'est léger, quasiment gratuit, instantané, et on peut tout expliquer.

---

## 2. Architecture

```
┌─────────────────────── Navigateur (Angular, port 4200) ───────────────────────┐
│                                                                               │
│  PromptPads ──(mixChange)──▶ AppComponent ──▶ ApiService ──HTTP──┐            │
│  LiveControls ─(paramChange)─▶   │                               │            │
│  StepGrid ────(stepToggle)──▶    │                               │            │
│  Compositions ─(save/update/…)─▶ │      AuthService + interceptor (JWT)       │
│                                  ▼                               │            │
│                        AudioEngineService ◀── instruments.ts     │            │
│                     (Tone.js : horloge + effets)  (fabriques de sons)         │
│                                  │                               │            │
│                             🔊 haut-parleurs                     │            │
└──────────────────────────────────────────────────────────────────┼────────────┘
                                                proxy /api → 3000 │
┌──────────────────────── Backend (Express, port 3000) ────────────▼────────────┐
│  app.js : routes ──▶ generator.js (générateur local) ──▶ genres.js (styles)   │
│                  ──▶ gemini.js (IA, réponse JSON imposée) ──────────▶ Google   │
│                  ──▶ recipe.js (format, validation, mélange)                  │
│                  ──▶ auth.js (JWT) + models/User.js, Composition.js ──▶ MongoDB│
└───────────────────────────────────────────────────────────────────────────────┘
```

### Fichiers

```
DubPrompt/
├── backend/
│   ├── src/
│   │   ├── server.js          démarrage : MongoDB (facultatif) + écoute du port
│   │   ├── app.js             routes Express et gestion des erreurs
│   │   ├── auth.js            jetons JWT : signature et middleware requireAuth
│   │   ├── recipe.js          FORMAT de la recette : validation, mélange pondéré
│   │   ├── genres.js          DONNÉES : 25 genres et 10 ambiances
│   │   ├── generator.js       générateur local : texte → recette (hasard reproductible)
│   │   ├── gemini.js          appel à Gemini avec un schéma JSON imposé
│   │   └── models/
│   │       ├── User.js        compte : email unique, mot de passe haché avec bcrypt
│   │       └── Composition.js composition sauvegardée, reliée à son auteur (ownerId)
│   ├── test/                  tests node:test (22 tests)
│   └── .env.example           clé Gemini, modèle, URI MongoDB, secret JWT
└── frontend/
    └── src/app/
        ├── app.ts / .html / .css      composant racine : relie tout
        ├── components/
        │   ├── prompt-pads/           les 8 pads de styles (façon Magenta)
        │   ├── live-controls/         menus et boutons rotatifs en direct
        │   ├── knob/                  bouton rotatif réutilisable (souris, molette, clavier)
        │   ├── visualizer/            spectre et forme d'onde sur un canvas
        │   ├── vu-meter/              vu-mètre stéréo à LED
        │   ├── dj-panel/              platine DJ : kills, loop roll, filtre, echo, sirène, build-up
        │   ├── xy-pad/                pad XY façon Kaoss Pad
        │   ├── milkdrop/              visuels MilkDrop (butterchurn) et menu des presets
        │   ├── isf-rack/              panneau de la chaîne de shaders ISF
        │   ├── hand-control/          contrôle par les mains (webcam, MediaPipe)
        │   ├── stage-overlay/         mode scène : webcam, mains et HUD sur les visuels plein écran
        │   ├── step-grid/             séquenceur 16 pas
        │   ├── account/               connexion, inscription, déconnexion
        │   └── compositions/          mes compositions : enregistrer, mettre à jour, charger, supprimer
        └── shared/
            ├── models/recipe.model.ts types, recette et pads par défaut, libellés
            ├── models/user.model.ts   compte public et réponse de connexion
            ├── interceptors/auth.interceptor.ts  ajoute le JWT aux requêtes /api, déconnecte sur 401
            ├── isf/
            │   ├── isf.ts                 lecture d'un fichier ISF, fabrication du shader WebGL
            │   ├── isf-renderer.ts        rendu WebGL 2 de la chaîne (passes, fusion, intensité)
            │   ├── isf-library.ts         15 shaders ISF écrits pour le projet
            │   └── isf-chain.service.ts   état de la chaîne, gardé dans le navigateur
            └── services/
                ├── api.service.ts           toutes les requêtes HTTP
                ├── auth.service.ts          inscription, connexion, utilisateur courant, jeton
                ├── audio-engine.service.ts  le moteur audio (horloge, effets)
                ├── instruments.ts           les sons : 5 batteries, 5 basses, 6 accords, 6 mélodies
                ├── pattern-tools.ts         mutations (Variation, Évolution auto)
                ├── tap-tempo.ts             calcul du tempo à partir des tapes
                ├── dj-rack.ts               nœuds audio DJ : filtre bipolaire, montée, crash
                ├── sirens.ts                sirène de festival et sirène dub
                ├── sample-bytes.ts          conversion des échantillons audio pour butterchurn
                ├── preset-style.ts          tri des presets MilkDrop : seulement les visuels sobres
                ├── hand-gestures.ts         gestes de la main (pince, poing, mains levées) → commandes
                ├── hand-tracking.service.ts caméra + MediaPipe, partagés par le panneau et le mode scène
                ├── stage-mode.service.ts    mode scène : plein écran, panneaux ouverts, côté, largeur
                ├── hand-pointer.ts          la main comme souris : clic, glissement, curseurs
                ├── performance.ts           calculs DJ purs : loop roll, étapes du build-up
                └── music-theory.ts          solfège (degrés → notes → fréquences)
```

Le découpage reprend celui des TP : **les composants n'appellent jamais HttpClient
directement**, ils passent par un service.

---

## 3. Le concept clé : la « recette »

Tout le projet tourne autour de cet objet JSON. Le backend le **produit**,
le frontend le **joue**, MongoDB le **stocke**.

```jsonc
{
  "name": "Afrobeat",
  "bpm": 108,              // tempo : 60 à 180
  "key": "F#",             // tonalité : C, C#, D… B
  "scale": "dorian",       // 10 gammes : minor, major, dorian, blues, pentatonicMinor…
  "density": 0.7,          // 0 à 1 : plus ou moins de notes
  "brightness": 0.55,      // 0 à 1 : son étouffé → son brillant
  "swing": 0.2,            // 0 à 1 : rythme droit → rythme « chaloupé »
  "delay": 0.3,            // 0 à 1 : quantité d'écho
  "reverb": 0.35,          // 0 à 1 : quantité de réverbération
  "kit": "acoustic",       // batterie : electro, 808, acoustic, lofi, chip
  "bassSound": "pluck",    // basse : sub, acid, pluck, fm, square
  "chordSound": "keys",    // accords : stab, pad, keys, organ, pluck, bell
  "leadSound": "flute",    // mélodie : none, bell, pluck, square, saw, flute
  "kick":  "x..x..x.x..x..x.",   // 16 pas = 1 mesure. x = coup, . = silence
  "snare": "....x.......x...",
  "hihat": "x.xxx.xxx.xxx.xx",
  "perc":  "..x..x..x.x..x..",   // percussions (clap, shaker, rimshot… selon le kit)
  "chord": "..x..x....x..x..",   // quand l'accord est joué
  "bass":  "1..1..5...1..5..",   // chiffre = note de basse, relative à l'accord
  "lead":  "3.4.5...6.5.....",   // chiffre = note de la mélodie dans la gamme (1 à 9)
  "chords": [1, 4, 5, 4]         // un accord par mesure : boucle de 4 mesures
}
```

**Pourquoi des chaînes de caractères comme `"x...x..."` ?** C'est lisible par un humain,
facile à produire pour une IA, et facile à vérifier avec une expression régulière
(`/^[x.]{16}$/`).

**Pourquoi 16 pas ?** Une mesure en 4/4 contient 4 temps, et chaque temps 4 doubles-croches.
Un kick sur `x...x...x...x...` tape donc sur chaque temps : c'est le « four on the floor » de la techno.

**Pourquoi des noms de sons plutôt que des réglages de synthé ?** L'IA choisit parmi des
sons qui ont un sens musical (« acid », « nappe », « 808 »). Le frontend sait ensuite
comment fabriquer chacun d'eux (`instruments.ts`).

---

## 4. Le backend en détail

### 4.1 Les routes (`app.js`)

| Méthode | URL | Rôle | Réponses |
|---|---|---|---|
| GET | `/api/health` | Dit si Gemini et MongoDB sont actifs (affiché dans l'en-tête) | 200 |
| POST | `/api/recipes/generate` | Corps `{ prompts: [{text, weight}], seed?, live? }` → `{ recipe, source, seed, warning? }` | 200, 400 |
| POST | `/api/auth/register` | Corps `{ name, email, password }` → `{ token, user }` | 201, 400, 409, 503 |
| POST | `/api/auth/login` | Corps `{ email, password }` → `{ token, user }` | 200, 401, 503 |
| GET | `/api/users/me` | JWT → le profil (pour rester connecté après un rechargement) | 200, 401, 503 |
| GET | `/api/compositions` | JWT → mes 100 dernières compositions | 200, 401, 503 |
| POST | `/api/compositions` | JWT + `{ name, prompts, recipe }` → la composition créée | 201, 400, 401, 503 |
| PUT | `/api/compositions/:id` | JWT + `{ name, prompts, recipe }` → la composition mise à jour | 200, 400, 401, 404, 503 |
| DELETE | `/api/compositions/:id` | JWT → supprime une de mes compositions | 204, 401, 404, 503 |

Différences avec le backend des TP, à savoir expliquer :

- **Pas de `try/catch` dans les routes.** Express 5 transmet automatiquement l'erreur d'une
  fonction `async` au gestionnaire d'erreurs central (en bas d'`app.js`).
- **Pas de CORS.** En développement, Angular passe par le proxy (`proxy.conf.json`). Pour le
  navigateur, frontend et API ont donc la même origine.
- **Le middleware `requireDatabase`** renvoie 503 si MongoDB n'est pas connecté. Sans lui,
  Mongoose mettrait la requête en attente pendant 10 secondes avant d'échouer.
- **L'ordre des middlewares compte.** Pour les compositions : `requireAuth` puis `requireDatabase`.
  Un visiteur sans jeton reçoit donc 401 même sans base, ce qui se teste sans MongoDB.
  Pour l'inscription, `validateRegistration` passe en premier : un formulaire invalide donne 400.

### 4.2 La génération : `POST /api/recipes/generate`

```
requête ──▶ parsePrompts()  ──invalide──▶ 400
                │ valide (1 à 8 styles)
                ▼
     clé Gemini ET live = false ?
          │ oui                       │ non (pas de clé, ou mode live)
          ▼                           ▼
   generateWithGemini()        generateLocally(prompts, seed)
          │ échec ───────────▶ generateLocally() + warning
          ▼
   sanitizeRecipe()  ──▶ 200 { recipe, source: "gemini", seed }
```

- **`seed` (graine)** : un nombre qui fixe le hasard. Mêmes styles + même graine = même
  musique. Le frontend garde la même graine tant qu'on bouge les curseurs, et en tire
  une nouvelle quand on clique sur « Nouvelle composition ».
- **`live`** : quand on bouge un curseur, on ne va pas appeler Gemini 10 fois par seconde
  (lent, quota limité). Le mélange live passe par le générateur local, qui répond en
  quelques millisecondes. Gemini sert à **composer** (bouton), le local à **mixer** (curseurs).
- L'application **fonctionne toujours**, même sans clé, sans réseau ou avec un quota dépassé.

### 4.3 `recipe.js` : le format de la recette

**`sanitizeRecipe(raw)`** prend n'importe quel objet et renvoie une recette **valide à coup sûr**.
- Les nombres sont bornés (`clamp`) : un `bpm: 999` devient 180.
- La tonalité, la gamme et les sons doivent appartenir à des listes fixes (`oneOf`).
- Les motifs doivent respecter leur expression régulière, sinon on prend ceux par défaut.

On l'applique à la réponse de Gemini **et** aux compositions envoyées par le client. C'est la règle
vue en TP : **on ne fait jamais confiance à une donnée externe**. Une IA peut se tromper
de format, exactement comme un client peut envoyer n'importe quoi.

**`parsePrompts(body)`** vérifie la requête : 1 à 8 styles, et garde ceux qui ont un texte
et un poids supérieur à 0. Renvoie `null` si aucun n'est actif, et la route répond alors 400.

**`blendRecipes(parts, random)`** mélange plusieurs recettes selon leurs poids :
- les **réglages numériques** font une **moyenne pondérée**. À 70 % techno (130 BPM) et
  30 % reggae (75 BPM), on obtient 130×0,7 + 75×0,3 = 113,5, arrondi à 114 BPM ;
- pour chaque **groupe de pistes** (kick, caisse claire, charley, percussions, batterie,
  accords + leur son, basse + son son, mélodie + son son, gamme, suite d'accords), on
  **tire au sort** la recette d'origine, avec une probabilité égale au poids. Le kick a
  7 chances sur 10 de venir de la techno. Le motif de mélodie est tiré **avec** son
  instrument, sinon on pourrait avoir une mélodie de chiptune jouée à la flûte ;
- la **tonalité** vient du style dominant.

C'est ce tirage pondéré qui donne l'effet Magenta : en montant progressivement un pad,
de plus en plus de pistes « basculent » vers ce style.

### 4.4 `genres.js` et `generator.js` : le générateur local

**`genres.js` ne contient que des données.** Chaque genre (25 au total : dub techno,
techno, house, trance, drum and bass, trap, hip-hop, lofi, jazz, reggae, afrobeat, funk,
disco, synthwave, ambient, chiptune, bossa nova, reggaeton, blues, cinématique, rock,
piano…) donne :
- des **plages** (`bpm: [124, 136]`) dans lesquelles la valeur est tirée au sort ;
- des **listes de choix** pour la gamme, la batterie, les sons, les motifs et les suites d'accords.

Les **ambiances** (sombre, joyeux, triste, mystérieux, calme, rapide, lent, sous-marin,
spatial, minimal) modifient un genre : « techno sombre » donne une gamme phrygienne et un son plus étouffé.

**`generator.js` transforme un texte en recette :**

1. **Hasard reproductible (`createRng`).** C'est un générateur pseudo-aléatoire (algorithme
   *mulberry32*) : à partir d'une graine, il produit toujours la même suite de nombres entre 0 et 1.
   `Math.random()` ne permet pas ça.
2. **Lecture du texte (`analyse`).** Il cherche les mots-clés **en mots entiers**, sinon
   « rap » serait trouvé dans « rapide ». Les mots longs sont cherchés d'abord, puis retirés du
   texte : « dub techno » déclenche le genre *dubtechno*, et pas en plus *dub* et *techno*.
3. **Tonalité demandée (`detectKey`).** « en la mineur », « en fa dièse », « in C# minor ».
   Le dièse ajoute un demi-ton, le bémol en retire un.
4. **Tirage (`fromGenre`).** Pour chaque champ, on tire une valeur dans la plage ou la liste
   du genre. Les motifs de batterie sont ensuite légèrement mutés (`mutatePattern`), donc
   jamais exactement identiques. La **mélodie** est inventée (`melody`) par une marche
   aléatoire : chaque note monte ou descend d'un petit intervalle par rapport à la précédente,
   ce qui sonne plus « chanté » que des notes au hasard.
5. **Texte inconnu.** Si aucun genre n'est reconnu (« musique pour un mariage sur la lune »),
   on tire un genre au hasard. N'importe quel texte donne donc de la musique, et toujours
   la même pour un texte et une graine donnés.
6. **Plusieurs styles (`generateLocally`).** Une recette par pad, puis `blendRecipes`.

### 4.5 `gemini.js` : l'appel à l'IA

- On utilise le SDK officiel `@google/genai` et la méthode `models.generateContent`.
- **Sortie structurée :** on donne à Gemini un `responseSchema`, et l'IA est **obligée** de
  répondre par un JSON de cette forme (types, champs obligatoires, valeurs possibles pour
  la tonalité, la gamme et les sons). On n'a donc pas à extraire un JSON d'un texte libre.
- Le prompt explique le format et liste les styles avec leurs poids. Il demande d'éviter les
  choix banals, avec une `temperature` de 1,2 (plus elle est haute, plus l'IA prend de risques).
- Gemini comprend **n'importe quelle description** (« musique de mariage indien sous la pluie »),
  là où le générateur local ne connaît que ses mots-clés.
- **La clé reste côté serveur** (`backend/.env`). Dans Angular, n'importe quel visiteur
  pourrait la lire dans l'onglet Sources ou Network et l'utiliser à nos frais.
  C'est le même principe que le secret JWT au TP1.

### 4.6 MongoDB : comptes et compositions

**`models/User.js`** reprend le modèle du TP1 : `name`, `email` (unique, en minuscules) et
`passwordHash` (`select: false`, donc jamais renvoyé sans le demander). Le mot de passe passe
par une propriété virtuelle `password`, hachée par bcrypt (10 tours) dans le hook
`pre("validate")` : **le mot de passe en clair n'est jamais stocké ni logué**. `toPublic()`
choisit les champs qu'une réponse peut contenir.

**`models/Composition.js`** contient `ownerId` (l'auteur, comme `Track` au TP2), `name`
(obligatoire, 60 caractères max), `prompts` (les pads) et `recipe`. `timestamps: true` ajoute
`createdAt` et `updatedAt`. La transformation `toJSON` renvoie `id` au lieu de `_id`.
L'index `{ ownerId: 1, updatedAt: -1 }` sert exactement la requête « mes compositions, les
plus récentes d'abord ».

**`auth.js`** signe un JWT `{ sub: identifiant }` valable 7 jours avec `JWT_SECRET`, et
`requireAuth` le vérifie puis met l'identifiant dans `req.userId`.

**Chacun ne voit que les siennes.** Toutes les requêtes filtrent sur `ownerId: req.userId` :
`find({ ownerId })`, et pour modifier ou supprimer, `findOneAndUpdate({ _id, ownerId })` /
`findOneAndDelete({ _id, ownerId })`. La composition d'un autre est donc **introuvable (404)**,
sans révéler qu'elle existe. L'identifiant vient du jeton signé, jamais du corps de la
requête : impossible de se faire passer pour quelqu'un d'autre en changeant un champ.

**Côté Angular**, `AuthService` garde le jeton dans `localStorage` (`dubprompt.token`) et
l'utilisateur dans un signal. `authInterceptor` ajoute `Authorization: Bearer …` aux seules
requêtes `/api/…` (pas aux CDN de MediaPipe), et déconnecte si le serveur répond 401 (jeton
expiré). Au chargement, `GET /api/users/me` vérifie le jeton gardé. Un `effect` de
`AppComponent` charge les compositions à la connexion et vide la liste à la déconnexion.
Il n'y a pas de `auth.guard.ts` comme au TP1 : l'application n'a qu'une page, et seul le
panneau « Mes compositions » dépend de la connexion.

---

## 5. Le frontend en détail

### 5.1 `music-theory.ts` : du degré à la fréquence

La recette parle en **degrés**. Le synthé a besoin de **fréquences** en hertz.

1. **Degré → demi-tons.** Une gamme est une liste d'écarts. En mineur : `[0, 2, 3, 5, 7, 8, 10]`.
   Le degré 3 en mineur est donc à 3 demi-tons de la tonique. Les gammes **pentatoniques** n'ont
   que 5 notes et la gamme **blues** 6 : le calcul utilise la longueur de la liste.
2. **Demi-tons → numéro MIDI.** `12 × (octave + 1) + position de la tonique + écart`.
   Pour ré mineur, degré 1, octave 4 : 12×5 + 2 + 0 = **62**. Un degré qui dépasse la gamme
   repart à l'octave du dessus (en gamme à 7 notes, le degré 8 = le degré 1, une octave plus haut).
3. **MIDI → hertz.** `440 × 2^((midi − 69) / 12)`. Le la 440 Hz est la note 69, et chaque
   octave double la fréquence.

Un **accord** (`chordFrequencies`) empile une note sur deux de la gamme : degrés d, d+2,
d+4 et d+6. Cela donne un accord de septième.

Ces fonctions sont **pures** (même entrée = même sortie, aucun effet de bord). C'est
pour ça qu'elles sont si faciles à tester.

### 5.2 `instruments.ts` : les sons

[Tone.js](https://tonejs.github.io/) est une bibliothèque construite sur la **Web Audio API**
du navigateur. Elle fournit des synthétiseurs, des effets et une horloge musicale.
Chaque nom de son de la recette correspond à une **fabrique** qui crée les bons synthés.

**Batteries (`createKit`).** Le kick est un `MembraneSynth`, une sinusoïde dont la hauteur
chute très vite (« boum »). Les autres voix sont du **bruit filtré** (`NoiseSynth` + `Filter`) :
un bruit court passé dans un filtre passe-bande donne un clap, dans un passe-haut un charley.
Les 5 kits changent ces réglages :

| Kit | Ce qui change |
|---|---|
| electro | kick classique, clap, charley sec |
| 808 | kick très long et grave qui « glisse » (trap), charley très court |
| acoustic | kick court, caisse claire plus large, percussion grave (rimshot / tom) |
| lofi | tout passe dans un filtre passe-bas, comme un vieux sampler |
| chip | sons très courts, façon console 8-bit |

**Basses (`createBass`)** : *sub* (sinusoïde pure), *acid* (dent de scie et filtre résonant
qui s'ouvre à chaque note, la fameuse TB-303), *pluck* (corde pincée), *fm* (synthèse FM :
un oscillateur en module un autre, son métallique), *square* (onde carrée).

**Accords (`createChords`)** : polyphoniques (`PolySynth`), donc plusieurs notes à la fois.
*stab* (bref, typique dub), *pad* (nappe : attaque lente, 3 oscillateurs légèrement
désaccordés), *keys* (piano électrique en FM), *organ*, *pluck*, *bell* (FM avec un rapport
de fréquences non entier, d'où un son de cloche).

**Mélodie (`createLead`)** : *bell*, *pluck*, *square* (8-bit), *saw* (synthé lead), *flute*,
ou *none* (pas de mélodie).

### 5.3 `audio-engine.service.ts` : le moteur

**a) Le démarrage (`play`).** Les navigateurs interdisent le son tant que l'utilisateur
n'a pas cliqué. `Tone.start()` débloque l'audio, et c'est pourquoi il est appelé dans le clic sur Play.

**b) Les effets (`buildEffects`), créés une seule fois :**

```
charley, caisse, percus, accords, mélodie ─▶ filtre ─▶ écho ─▶ réverb ─▶ limiteur ─▶ 🔊
kick, basse ──────────────────────────────────────────────────────────▶ limiteur
```

Le kick et la basse ne passent pas dans l'écho : en dub, on garde le bas du spectre
« sec », sinon tout devient boueux. Le **limiteur** final empêche la saturation.

**c) Les instruments (`syncVoices`).** Le moteur retient le nom du son de chaque instrument.
Quand la recette change, il **ne recrée que les instruments dont le son a changé**, et
détruit (`dispose()`) les anciens pour libérer la mémoire audio.

**d) L'horloge (`scheduleRepeat` + `tick`).** Le Transport de Tone.js appelle `tick(time)`
à chaque double-croche, donc 16 fois par mesure. À chaque appel, `tick` :
1. au **début d'une mesure**, applique la composition en attente, ou une évolution
   automatique (toutes les 4 mesures si l'option est cochée) ;
2. lit la recette **actuelle** (`this.recipe()`) ;
3. déclenche chaque instrument dont le motif contient un `x` à ce pas ;
4. calcule la basse **relativement à l'accord** (`degré de l'accord + chiffre − 1`), pour
   qu'elle suive l'harmonie. La mélodie, elle, suit la **gamme** ;
5. applique la **densité** avec un peu de hasard : des charleys « fantômes » sont ajoutés,
   et des notes de basse sont sautées quand la densité est faible.

**e) Deux façons de changer la musique :**
- `update()` pour un curseur, un menu ou une case du séquenceur : **immédiat** ;
- `load()` pour une nouvelle composition ou un preset : **mise en attente** (`pending`)
  jusqu'au début de la mesure suivante. Le changement tombe en rythme, comme un DJ qui
  enchaîne sur le temps fort. Pendant l'attente, l'interface affiche « changement à la prochaine mesure… ».

**f) Le paramètre `time`.** Tone.js programme les sons **un peu en avance**, avec un instant
précis sur l'horloge audio, pour qu'aucun retard de JavaScript ne fasse « boiter » le rythme.
`Tone.getDraw().schedule()` met à jour l'affichage (la case en surbrillance) au moment où le
son sort vraiment.

**g) Les réglages (`applyParameters`)** traduisent les valeurs 0→1 en valeurs audio :

| Réglage | Effet réel |
|---|---|
| bpm | `transport.bpm` (avec une rampe de 0,3 s pour éviter les à-coups) |
| swing | `transport.swing` : retarde une double-croche sur deux |
| brightness | fréquence de coupure du filtre : 200 × 2^(brightness×6), soit de 200 Hz à 12 800 Hz. L'échelle est exponentielle, parce que l'oreille perçoit les fréquences ainsi. |
| delay | réinjection de l'écho (bornée à 0,75 pour éviter l'emballement) et volume de l'écho |
| reverb | volume de la réverbération |

### 5.4 `pattern-tools.ts` : faire vivre la boucle

- `mutatePattern` inverse chaque pas avec une petite probabilité (un coup apparaît ou disparaît).
- `mutateMelody` change 3 notes : en ajoute, en retire, ou décale d'un degré.
- `evolve` ne modifie **qu'une seule piste** à la fois : la boucle change sans devenir méconnaissable.
- **Variation** applique `evolve` 3 fois. **Évolution auto** l'applique toutes les 4 mesures.

### 5.5 Les signals et les composants

L'état est dans des **signals**, comme aux TP :
- `AudioEngineService` contient `recipe`, `playing`, `step`, `bar`, `waiting`, `evolving` et `recording` ;
- `AppComponent` contient `pads`, `live`, `loading`, `message`, `error`, `health`, `compositions` et `currentCompositionId` ;
- `AuthService` contient `token` et `currentUser` (et `loggedIn`, calculé).

Les 4 composants enfants sont **« présentationnels »** : ils reçoivent des données avec
`input()` et préviennent le parent avec `output()`. Ils ne connaissent ni l'API ni Tone.js.

| Composant | Entrées | Sorties |
|---|---|---|
| `PromptPads` | `pads` (**`model()`**, liaison bidirectionnelle `[(pads)]`) | `mixChange` |
| `LiveControls` | `recipe` | `paramChange` (ex. `{ bpm: 90 }` ou `{ kit: '808' }`), `tap` |
| `Knob` | `value`, `label`, `min`, `max`, `step`, `display`, `bipolar`, `resetValue` | `valueChange` |
| `XyPad` | — | `move` (`{ x, y }`), `release` |
| `StepGrid` | `recipe`, `step`, `bar` | `stepToggle` (`{ track, index }`) |
| `Compositions` | `compositions`, `currentId`, `busy` | `save`, `update`, `load`, `remove` |

`Account` (connexion / inscription) fait exception, comme les pages de login du TP1 : il passe
par `AuthService`, jamais directement par `HttpClient`.

Quelques points de `PromptPads` et `AppComponent` à savoir expliquer :
- **L'orbe colorée** grossit avec le poids grâce à des **variables CSS** :
  `[style.--w]="pad.weight"` côté template, `transform: scale(calc(0.45 + var(--w) * 0.55))` côté CSS.
- **Texte d'un pad :** l'événement `(input)` met le texte à jour à chaque frappe **sans**
  relancer la musique. L'événement `(change)` (touche Entrée ou sortie du champ) relance le mélange.
- **Anti-rebond (debounce) :** quand on fait glisser un curseur, il émet des dizaines
  d'événements. `onMixChange()` attend 300 ms sans mouvement avant d'envoyer **une seule** requête.
- **Réponses dans le désordre :** si deux requêtes partent, la plus ancienne peut arriver
  en dernier. Chaque requête reçoit un numéro (`requestId`), et une réponse dont le numéro
  n'est pas le dernier est ignorée.

Les sorties ne s'appellent pas `change` ou `toggle` : ce sont des noms d'événements natifs
du DOM, et un événement `change` d'un `<input>` interne « remonterait » jusqu'au parent
et déclencherait notre handler par erreur.

### 5.6 L'interface qui réagit au son

L'interface est faite pour ressembler à du matériel de studio et **bouger avec la musique**.

- **Les analyseurs** (`audio-engine.service.ts`) : le limiteur, dernier maillon avant les
  haut-parleurs, est aussi branché (`limiter.fan(...)`) sur un `Tone.FFT` (spectre), un
  `Tone.Waveform` (forme d'onde) et un `Tone.Meter` stéréo (niveau). Ils écoutent sans
  modifier le son. Le moteur les expose avec `spectrum()`, `waveform()` et `levels()`.
- **Le visualiseur et le vu-mètre** lisent ces valeurs **60 fois par seconde** avec
  `requestAnimationFrame`. Ils dessinent dans un `<canvas>` ou changent des variables CSS
  directement, **sans signal** : 60 mises à jour par seconde n'ont pas à passer par Angular.
  Les barres du spectre suivent une échelle logarithmique, comme l'oreille.
- **La pulsation** : le signal calculé `pulse` d'`AppComponent` vaut vrai pendant le pas où
  le kick frappe. Il pose la classe `pulse` sur le composant, et le CSS fait grossir le bouton
  Play et les orbes. L'astuce : `transition: none` pendant la pulsation (attaque immédiate),
  et une transition de 0,25 s au retour (relâchement doux), comme l'enveloppe d'un son.
- **Le fond d'ambiance** : une tache de lumière floue par pad, d'opacité proportionnelle
  au poids. Changer le mélange change la couleur de toute la page.
- **Les boutons rotatifs** (`KnobComponent`) remplacent les curseurs. Ils gardent
  `role="slider"` et les attributs `aria-value*` : un lecteur d'écran les annonce comme des
  curseurs, et ils se règlent aussi au clavier.
- **Enregistrer** : un `Tone.Recorder` branché sur le limiteur capte la sortie, effets compris.
  À l'arrêt, le fichier est proposé au téléchargement (webm, ogg ou m4a selon le navigateur).
- **Raccourcis clavier** : Espace, 1 à 8, V, T, R. Ils sont ignorés quand on tape dans un champ.
- **Respect de `prefers-reduced-motion`** : les animations décoratives s'arrêtent si
  l'utilisateur a demandé moins d'animations dans son système.

### 5.7 La platine DJ

Un panneau d'effets de performance, joués en direct par-dessus la boucle.

**Le rack DJ (`dj-rack.ts`)** s'insère juste avant le limiteur : tout le mix passe par un
passe-bas puis un passe-haut. Le **filtre DJ bipolaire** est un seul réglage de -1 à 1 :
à gauche le passe-bas se ferme (son étouffé), à droite le passe-haut se ferme (plus de basse),
au centre les deux sont grands ouverts. Les fréquences suivent une échelle en octaves
(`20000 * 2 ** (valeur * 7)`), parce que l'oreille entend les octaves comme des pas égaux.

**Ce qui passe par `tick()`** (le moteur décide de chaque note, il suffit d'ajouter des conditions) :
- **Kill** : avant de jouer une piste, `tick()` regarde si elle est coupée.
- **Loop roll** : tant qu'on maintient « 1/8 », les notes jouées tournent en rond sur 2 pas,
  mais le compteur réel continue. Au relâchement, on retombe là où on serait sans le roll :
  c'est le mode « slip » des platines Pioneer. Le calcul est dans `playedIndex()`.
- **Build-up → Drop** : la montée démarre au début de la mesure suivante et dure 4 mesures.
  Un souffle filtré monte, les basses du mix s'effacent, la caisse claire accélère
  (noires → croches → doubles-croches). La 4e mesure coupe kick et basse pour créer
  la tension. Au début de la 5e : crash, retour des basses, et la page flashe.

**Les effets à maintenir** :
- **Echo throw** : l'écho passe à fond avec une réinjection de 0,85 (contre 0,75 au maximum
  d'habitude), puis revient au réglage de la recette au relâchement.
- **Sirènes** (`sirens.ts`), deux au choix :
  - **Festival** (par défaut) : la sirène d'alerte géante des main stages. Elle gonfle, monte
    de deux octaves en deux secondes, plane avec un vibrato, puis redescend lentement au
    relâchement. Elle est construite en couches : 5 dents de scie et 3 carrés légèrement
    désaccordés (`FatOscillator`), plus un sub une octave en dessous. Le tout passe dans
    une saturation, un filtre qui s'ouvre quand elle monte, un chorus, une réverb de 7 s et
    un élargisseur stéréo. Un seul `Signal` de hauteur pilote tous les oscillateurs : on le
    fait glisser, et tout suit.
    Les oscillateurs des sirènes ne tournent que quand on les tient (et quelques secondes après,
    le temps que le son s'éteigne). Avant, ils tournaient en silence dès le Play : ce calcul
    inutile, dont une réverb de 7 s, faisait grésiller la musique sur les appareils moins puissants qu'un Mac.
  - **Dub** : un oscillateur dont la hauteur est balancée par un LFO, qui monte et accélère
    tant qu'on la tient. Elle part aussi dans l'écho, comme dans les sound systems.
- **Pad XY** : X pilote le filtre DJ, Y l'echo throw. Au relâchement, tout revient.

**Pourquoi `DjPanel` injecte le moteur** alors que les autres panneaux sont présentationnels :
il a une dizaine de gestes propres au moteur. Les relayer par des `output()` obligerait
`AppComponent` à recopier chaque appel sans rien y ajouter. Le `XyPad`, lui, reste
présentationnel : il émet une position et c'est le panneau qui décide quoi en faire.

### 5.8 Les visuels MilkDrop (butterchurn)

[butterchurn](https://github.com/jberg/butterchurn) (licence MIT) recode en WebGL 2 le
visualiseur MilkDrop de Winamp. Chaque **preset** est un petit programme qui dessine une image
à partir du son : formes, déformations, couleurs qui suivent les basses, les médiums et les aigus.
L'application charge 4 packs (395 presets) et n'en garde que les plus sobres (voir plus bas).

**Le branchement audio.** Normalement, on donne à butterchurn le contexte audio et un nœud à
écouter. Mais Tone.js enveloppe le contexte du navigateur dans sa propre surcouche
(`standardized-audio-context`), et brancher un de ses nœuds sur un nœud « natif » échoue.
On contourne le problème : butterchurn est créé **sans contexte audio** (`null`), et à chaque
image on lui passe nous-mêmes les 1 024 derniers échantillons gauche et droite de la sortie
(`render({ audioLevels })`). Ils viennent d'un `Tone.Analyser` branché sur le limiteur,
comme le spectre et le vu-mètre. Butterchurn voit donc exactement ce qu'on entend, effets DJ
et sirènes compris. `sample-bytes.ts` convertit les échantillons (-1 à 1) en octets (0 à 255),
le format qu'attend butterchurn.

**Le tri : seulement des visuels sobres.** Beaucoup de presets MilkDrop sont très
psychédéliques. L'application n'en garde que **64 sur 395** : des motifs simples (cercles,
lignes, ondes, étoiles, tunnels, feu, glace) avec des couleurs calmes. `isStylish()`
(`preset-style.ts`) ne « regarde » pas l'image : elle lit les paramètres du preset et écarte :
- les couleurs inversées ou les flashs (`solarize`, `invert`, `brighten`) ;
- le miroir façon kaléidoscope (`echo_alpha` et `echo_orient`), seulement s'il n'y a pas de
  shader de composition, car sinon butterchurn ignore ce réglage ;
- la déformation liquide (`warp`), les zooms et rotations qui donnent le tournis ;
- les teintes qui tournent en arc-en-ciel, et les couleurs qui varient sans arrêt avec le temps
  ou le son (plus de 3 couleurs animées dans les équations) ;
- les presets trop chargés : plus de 3 500 caractères de code (shaders et équations).
  Un nom qui annonce un motif sobre (feu, glace, étoiles, lignes…) a droit à 9 000 ;
- les noms à thème « trip », organique ou criard, et les mashups.

Comme ce tri reste automatique, le bouton 🚫 masque un preset : il reste barré dans la liste
(pour pouvoir le ré-afficher) mais ne sort plus au hasard, en auto ni avec suivant/précédent.

**Le menu.** Une recherche (titre ou auteur), des favoris (★, gardés dans `localStorage`),
précédent, suivant et hasard, un fondu réglable entre deux presets, un changement automatique
(15 s, 30 s ou 1 min), et une option « nouveau preset à chaque drop » : quand le build-up
arrive au drop, l'image change d'un coup, sans fondu. Le bouton ⤢ (ou la touche F) passe
les visuels en plein écran, pour les projeter.

**Les performances.**
- Les bibliothèques pèsent ~2,5 Mo. Elles sont chargées **à la demande** avec `import()` :
  Angular en fait des fichiers séparés, et le reste du site s'affiche sans les attendre.
  Le premier pack de presets arrive d'abord, les trois autres ensuite.
- On ne dessine que si les visuels sont à l'écran (`IntersectionObserver`) ou en plein écran.
- La résolution est limitée à 1,5× pour garder un bon nombre d'images par seconde sur les écrans Retina.

### 5.9 La chaîne de shaders ISF

**ISF** (Interactive Shader Format, [isf.video](https://isf.video)) est le format de shaders
des logiciels VJ (VDMX, Resolume, Millumin…). Un fichier `.fs` contient du code GLSL précédé
d'un en-tête JSON qui décrit ses réglages (`INPUTS` : float, couleur, booléen, liste…) et
ses passes de rendu (`PASSES`). Grâce à cet en-tête, l'interface peut **générer toute seule**
les curseurs d'un shader qu'elle ne connaît pas.

**Le chemin de l'image :**

```
MilkDrop (canvas caché) ─┐
        ou fond noir ────┴→ shader 1 → fusion → shader 2 → fusion → … → canvas affiché
```

- `isf.ts` lit l'en-tête, puis fabrique le shader WebGL : il ajoute les variables globales ISF
  (`TIME`, `RENDERSIZE`, `PASSINDEX`…), déclare les réglages, et traduit les fonctions ISF
  (`IMG_NORM_PIXEL`, `IMG_PIXEL`, `IMG_THIS_PIXEL`, `IMG_SIZE`) en appels GLSL `texture2D`.
- `isf-renderer.ts` dessine chaque maillon dans une texture hors écran (framebuffer), puis une
  passe de **fusion** pose ce résultat sur l'image précédente avec son **intensité** (0 à 100 %)
  et son **mode** : mélange, addition (idéal pour poser des ondes lumineuses sur une image),
  ou écran. Deux textures servent en alternance (« ping-pong ») : un maillon ne lit jamais
  la texture dans laquelle il écrit.
- **Passes et buffers persistants** : un shader peut dessiner en plusieurs passes dans des
  buffers nommés (`TARGET`). Avec `PERSISTENT`, le buffer garde son image d'une frame à l'autre.
  C'est ce qui permet les traînées : chaque buffer est doublé (lecture / écriture).
- **Le son** : les entrées ISF `audio` (forme d'onde) et `audioFFT` (spectre) reçoivent le son
  du moteur, sous forme de textures de 256 × 1 pixels mises à jour à chaque image.
- **Les générateurs** (Ondes, Cercles, Feu, Glace, Lasers) créent leur propre image. Les
  **filtres** (Halo, Décalage RVB, Traînées, CRT, Pixels, Miroir, Bichromie, Contours, Vignette,
  Glitch) transforment celle qui arrive. On les reconnaît à leur entrée `inputImage`.
- **Importer ses shaders** : n'importe quel fichier ISF (par exemple depuis editor.isf.video)
  s'ajoute à la bibliothèque. Une erreur de compilation s'affiche sur le maillon concerné,
  sans casser le reste de la chaîne.
- La chaîne, ses réglages et les shaders importés sont gardés dans `localStorage`.

### 5.10 Le contrôle par les mains (MediaPipe HandLandmarker)

**MediaPipe Tasks** (Google) fait tourner des modèles d'IA de vision **dans le navigateur**,
en WebAssembly et sur la carte graphique. **HandLandmarker** trouve les mains dans une image
et renvoie 21 points par main (poignet, articulations et bouts des doigts), en coordonnées de 0 à 1.

**Le fonctionnement (`hand-tracking.service.ts`, partagé par le panneau et le mode scène) :**
1. « Activer la caméra » demande l'accès à la webcam (`getUserMedia`).
2. MediaPipe est chargé à ce moment seulement (`import()` dynamique). Ses fichiers WebAssembly
   sont copiés dans le site au build (`angular.json`, section `assets`). Le modèle (~7,8 Mo)
   vient des serveurs de Google. On essaie la carte graphique (`GPU`), sinon le processeur.
3. À chaque nouvelle image de la caméra, `detectForVideo()` renvoie les points des mains.
   Le squelette est dessiné par-dessus la vidéo, en miroir.
4. `HandMapper` (`hand-gestures.ts`) en déduit des gestes et pilote le moteur audio.

**Reconnaître un geste sans IA supplémentaire** : on compare des distances entre points,
**rapportées à la taille de la main** (poignet → base du majeur). Le geste marche ainsi que
la main soit près ou loin de la caméra.
- **Doigt tendu** : son bout est nettement plus loin du poignet que son articulation du milieu.
- **Poing** : aucun doigt tendu. **Pince** : bout du pouce et bout de l'index presque collés.
- La pince a une **hystérésis** : on y entre sous 0,35 mais on n'en sort qu'au-dessus de 0,55,
  pour qu'elle ne clignote pas quand les doigts tremblent autour du seuil.
- Le poing doit **tenir 4 images** avant de se déclencher (pas de faux départs).
- La sirène part quand **les deux index pointent vers le haut** ☝️☝️ : sur chaque main, index tendu,
  majeur, annulaire et auriculaire repliés, et le bout de l'index au-dessus de sa base (`isPointingUp`).
  La hauteur des mains et le pouce n'ont pas d'importance. MediaPipe perd parfois une main pendant une
  image : il suffit de **3 images sur les 6 dernières** pour la lancer, et il faut 8 images de suite
  sans le geste pour l'arrêter. Au départ, il fallait lever les poignets dans le tiers haut de l'image :
  les mains sortaient du cadre, la sirène ne partait presque jamais, et le curseur cliquait au passage
  dans la barre du haut.
- Avec deux mains à l'image (ou pendant la sirène), le **curseur est coupé** : ce n'est pas un pointage.
- **Signe 🤙** : auriculaire tendu ; index, majeur et annulaire repliés (on teste chaque doigt séparément) ;
  pouce écarté, c'est-à-dire son bout loin de la base de l'index (plus de 0,6 fois la taille de la main).
  Tenu 4 images, il lance une **montée tenue** : elle monte sur 4 mesures, puis reste au sommet de la tension
  (souffle au maximum, roulement de caisse claire, kick et basse coupés) aussi longtemps qu'on garde le signe.
  **Le drop ne part qu'au relâchement** (signe défait 4 images, ou main sortie de l'image), au pas suivant
  pour rester dans le rythme. Relâché avant le début de la montée, il l'annule sans drop. La décision est
  dans `buildPhase()` (`performance.ts`) ; la touche B garde le drop automatique après 4 mesures.
- La position de la pince est **lissée** (moyenne glissante) pour que le filtre ne tremble pas.

**Les gestes :**
| Geste | Effet |
|---|---|
| 🤏 Pincer et déplacer | pad XY : gauche/droite = filtre DJ, bas/haut = écho. On relâche, tout revient. |
| ✊ Fermer le poing | coupe kick et basse. On rouvre la main : drop. |
| ☝️☝️ Pointer les deux index vers le haut | sirène, tant que les deux index pointent vers le haut. |
| 🤙 Faire le signe 🤙 (pouce et petit doigt levés, façon Griezmann) | montée tenue tant qu'on garde le signe ; on enlève la main → drop. |

Chaque geste peut être désactivé dans le panneau. **Vie privée** : l'image est analysée
sur l'ordinateur, elle n'est envoyée nulle part.

**Le mode scène** (bouton « Mode scène » ou touche M) passe **toute l'application** en plein écran :
- **Les visuels** (MilkDrop + chaîne ISF) deviennent le fond. La scène des visuels passe en
  `position: fixed` sur tout l'écran (la carte qui la contient n'a plus de `backdrop-filter`,
  sinon le fond resterait enfermé dans la carte).
- **La webcam** est posée dessus, en miroir et en transparence (`mix-blend-mode: screen` : le
  noir de la vidéo disparaît), avec le **squelette néon des mains** et un **HUD** (morceau,
  tempo, gestes actifs, jauges du filtre, de l'écho et de la montée, COUPE / SIRÈNE / DROP).
- **Une barre en haut** avec un **menu déroulant « Panneaux »** et une icône par section :
  chaque section du site (lecture, pads, réglages, séquenceur, platine DJ, mains, presets
  MilkDrop, shaders ISF, mes compositions) s'affiche en **panneau** sur un côté de l'écran.
  On choisit le côté (⇄), la largeur (⇤ / ⇥), l'opacité de la caméra, et on quitte (✕ ou Échap).
  Ce sont **les mêmes composants** que sur la page : seul le CSS change (classe `stage-mode`
  sur l'application), donc rien n'est dupliqué et tout reste synchronisé.

**La main comme souris (`hand-pointer.ts`).** En mode scène, un curseur suit le point de pince.
- Une pince qui **commence au-dessus d'un panneau** (attribut `data-stage-ui`) agit sur l'interface :
  pincer puis relâcher sur un bouton = clic ; pincer et bouger sur un bouton rotatif, le pad XY
  ou un bouton « à maintenir » = glissement ; sur un curseur (`<input type=range>`), sa valeur
  suit la main ; sur un menu déroulant, chaque pince passe au choix suivant.
- Une pince qui **commence au-dessus des visuels** garde son rôle d'effet (filtre / écho).
- Les navigateurs n'exécutent pas l'action par défaut d'un événement simulé (un curseur
  ne bouge pas tout seul) : chaque type d'élément est donc traité à la main. Pour les composants
  qui écoutent les événements `pointer…`, on envoie des `PointerEvent` simulés, et les
  mouvements suivants vont à l'élément saisi (comme une capture de pointeur).
- La position de la main est convertie en pixels d'écran en tenant compte de la vidéo affichée
  en `object-fit: cover` (bords coupés) et en miroir : le curseur tombe sous le doigt affiché.
- L'élément survolé est entouré (cyan), celui qu'on tient aussi (orange).
- **Viser facilement** (surtout la barre du haut) :
  - un **aimant** choisit le bouton le plus proche si la main n'est pas pile dessus (56 px dans
    la barre du haut, 28 px ailleurs), et garde le même tant qu'on reste près de lui ;
  - la pince saisit **l'élément surligné juste avant** de fermer les doigts : fermer la pince
    déplace un peu le point entre le pouce et l'index, ça ne doit pas changer de cible ;
  - le clic est validé si on relâche sur l'élément **ou** sans avoir bougé de plus de 90 px ;
  - les mouvements de la main sont **agrandis de 30 %** autour du centre de l'écran : on atteint
    le haut sans sortir la main du cadre de la caméra, là où la détection est moins fiable ;
  - caméra active, la barre du haut **grossit** (boutons de 3,2 rem).
  - **clic par maintien** dans la barre du haut : rester 0,7 s sur un bouton le clique, sans
    pincer (un anneau orange se remplit autour du curseur). Un seul clic par survol. « Couper la
    caméra » et « Quitter » ne réagissent qu'à la pince, pour éviter de les déclencher par accident.

**Piège CSS rencontré : le fond coupé en deux.** Au départ, la scène des visuels restait dans
sa carte, elle-même dans la colonne des panneaux, et passait en `position: fixed`. Mais la
colonne a sa propre zone de défilement (`overflow: auto`) et un `transform` sur un parent
change la référence d'un élément fixé : le fond était découpé à la taille de la colonne (moitié
de l'écran noire) et cachait les panneaux. La solution retenue : en mode scène, `milkdrop.ts`
**déplace l'élément de la scène** à la racine de l'application (un commentaire HTML garde sa
place d'origine), et le remet en sortant. Angular continue de mettre à jour ses liaisons :
il garde une référence vers l'élément, pas vers sa position dans la page.

Le plein écran doit être demandé **pendant** le clic ou l'appui sur une touche (règle des
navigateurs) : `StageModeService` garde une référence vers l'élément racine de l'application
et appelle `requestFullscreen()` tout de suite, avant de démarrer la caméra.

---

## 6. Deux flux complets

### Bouger le curseur d'un pad (mode live)

1. `PromptPads.setWeight()` met à jour le signal `pads` (partagé avec le parent grâce à `model()`) et émet `mixChange`.
2. `AppComponent.onMixChange()` relance un minuteur de 300 ms.
3. Au bout de 300 ms sans mouvement, `mix()` envoie `POST /api/recipes/generate` avec les pads actifs, **la graine actuelle** et `live: true`.
4. Le backend utilise `generateLocally` : une recette par pad (toujours la même grâce à la graine), puis le mélange pondéré.
5. La réponse arrive en quelques millisecondes. `engine.load(recipe)` la met en attente.
6. Au début de la mesure suivante, `tick()` l'applique : instruments remplacés si besoin, effets ajustés, nouvelles notes.

### Cliquer sur « Nouvelle composition »

1. `compose()` tire une **nouvelle graine**.
2. `POST /api/recipes/generate` avec `live: false`.
3. Avec une clé : Gemini compose, puis `sanitizeRecipe` valide. Sans clé : `generateLocally`.
4. Même suite qu'au-dessus (attente de la mesure, puis changement). Un message indique qui a composé.

---

## 7. Lancer le projet

Voir le [README](README.md). En résumé : `npm install` puis `npm start` dans `backend/`
et dans `frontend/`, dans deux terminaux, puis ouvrir http://localhost:4200.

**Obtenir une clé Gemini :** https://aistudio.google.com/apikey (compte Google). La coller dans
`backend/.env` (`GEMINI_API_KEY=...`) puis redémarrer le backend. L'en-tête de l'application
affiche alors « IA : Gemini ». Vérifiez les quotas gratuits sur la page de tarifs de
Google AI Studio. Seul le bouton de composition appelle Gemini, pas les curseurs.

**Activer les comptes et les compositions :** mettre dans `MONGODB_URI` une URI MongoDB Atlas
(même démarche que pour les TP) et un secret dans `JWT_SECRET`, puis redémarrer le backend.
Les données sont dans les collections `users` et `compositions`.

---

## 8. Les tests

**Backend : `npm test`, 22 tests, sans MongoDB ni Gemini.**
- `recipe.test.js` : `sanitizeRecipe` borne et corrige, `parsePrompts` refuse les entrées
  invalides, la moyenne pondérée est juste (60×0,75 + 160×0,25 = 85), et le tirage pondéré
  suit les poids (avec un hasard « truqué » `() => 0` ou `() => 0.9`).
- `generator.test.js` : tous les motifs des 25 genres sont valides, les mots entiers sont
  respectés (« rapide » ≠ « rap »), la détection de tonalité marche en français et en anglais,
  même graine = même musique, 20 graines = 20 musiques différentes avec au moins 6 tonalités,
  un texte inconnu donne une recette valide, chaque genre a ses instruments.
- `api.test.js` : l'application démarre sur un port libre (`listen(0)`), puis on vérifie
  `/api/health`, une génération locale, la reproductibilité avec une graine, un 400 sans
  style, puis les comptes sans base : formulaire d'inscription invalide → 400 ; inscription et
  connexion → 503 ; compositions sans jeton ou avec un faux jeton → 401 ; avec un vrai jeton
  (signé par `signToken`) → 503.

Le parcours complet a aussi été vérifié une fois avec une vraie base MongoDB (en mémoire) :
inscription, email en double (409), mauvais mot de passe (401), création, liste, mise à jour,
suppression, et **isolation** : un second compte ne voit pas, ne modifie pas et ne supprime pas
la composition du premier (404). Le mot de passe est bien stocké sous forme de hash bcrypt.

**Frontend : `npm test`, 62 tests Vitest, sans backend.**
- `music-theory.spec.ts` : la 440 Hz, degrés → MIDI, passage d'octave, gammes pentatoniques, accord de do majeur.
- `pattern-tools.spec.ts` : les mutations, avec un hasard contrôlé (`fakeRandom`).
- `hand-pointer.spec.ts` : position du curseur à l'écran (miroir, vidéo plus haute que l'écran avec bords coupés), valeur d'un curseur selon la position de la main, agrandissement des mouvements, et aimant vers le bouton le plus proche.
- `hand-gestures.spec.ts` : avec des mains de test (ouverte, poing, pince) : comptage des doigts, reconnaissance des poses, hystérésis de la pince, point de pince en miroir, et les commandes envoyées (pad XY puis relâchement, coupe seulement après 4 images de poing, sirène à deux mains levées, geste désactivé ignoré).
- `isf.spec.ts` : lecture de l'en-tête (entrées, passes, filtre ou générateur), refus d'un fichier invalide, valeurs par défaut, traduction des fonctions ISF, déclaration des réglages et des textures.
- `preset-style.spec.ts` : un preset calme et court est gardé ; inversion, déformation, zoom, rotation, arc-en-ciel, couleurs qui clignotent, code trop long et nom « trip » sont écartés ; le miroir n'est écarté que sans shader de composition.
- `sample-bytes.spec.ts` : -1 / 0 / 1 deviennent 0 / 128 / 255, écrêtage, silence par défaut, mélange mono.
- `performance.spec.ts` : le loop roll se cale sur la grille et reprend au bon endroit, la caisse claire du build-up accélère (4, 8, 16, 16 coups par mesure), kick et basse coupés sur la dernière mesure.
- `tap-tempo.spec.ts` : moyenne des intervalles, remise à zéro après une pause, tempo borné entre 60 et 180.
- `api.service.spec.ts` : `HttpTestingController` intercepte les requêtes. On vérifie l'URL,
  la méthode et le corps (styles, graine, mode), puis on simule la réponse avec `flush`.
- `auth.interceptor.spec.ts` : le jeton est ajouté aux requêtes `/api` et pas aux autres sites ;
  une réponse 401 déconnecte.

**Pourquoi passer le hasard en paramètre ?** Une fonction qui appelle `Math.random()` en
interne donne un résultat différent à chaque fois : impossible d'écrire `expect(...).toBe(...)`.
En passant `random` en paramètre (avec `Math.random` par défaut), les tests peuvent fournir
un hasard prévisible. C'est une **injection de dépendance**, en version fonction.

---

## 9. Questions probables à l'oral

**Pourquoi l'IA ne génère-t-elle pas directement l'audio ?**
Générer de l'audio en temps réel (Lyria, Magenta RT) demande soit un GPU puissant,
soit une API expérimentale qui envoie de l'audio brut en continu par WebSocket.
Cela impose un relais serveur et une gestion de tampon contre les à-coups réseau.
En faisant générer une partition, on garde l'IA pour la partie « créative » (rythmes,
harmonie, instruments, ambiance), avec une seule requête légère. Le son reste instantané
et modifiable en direct.

**Comment fonctionne le mélange de styles ?**
Moyenne pondérée pour les réglages numériques, et tirage au sort pondéré, piste par piste,
pour les motifs et les instruments. Avec la même graine, monter un pad fait basculer
progressivement de plus en plus de pistes vers ce style.

**Pourquoi le mode live n'utilise-t-il pas Gemini ?**
Un curseur émet des dizaines de valeurs par seconde. Même avec l'anti-rebond, appeler une IA
distante à chaque mouvement serait lent (une à deux secondes de réponse) et épuiserait le quota.
Le générateur local répond en quelques millisecondes et gratuitement.

**Qu'est-ce qu'une graine (seed) ?**
Le nombre de départ d'un générateur pseudo-aléatoire. Même graine, même suite de nombres,
donc même composition. Elle sert à garder la composition stable pendant qu'on mixe, et à rendre les tests reproductibles.

**Que se passe-t-il si Gemini renvoie n'importe quoi ?**
Le schéma JSON impose déjà la forme. Ensuite, `sanitizeRecipe` vérifie chaque champ et
remplace ce qui est invalide. Si l'appel échoue (quota, réseau, clé), le générateur local
prend le relais avec un message d'avertissement.

**Pourquoi la clé n'est-elle pas dans Angular ?**
Tout le code Angular est envoyé au navigateur : n'importe qui peut le lire.

**Comment la musique change-t-elle sans s'arrêter, et en rythme ?**
`tick()` est appelé 16 fois par mesure et relit la recette à chaque fois. Une nouvelle
composition est mise en attente et appliquée au pas 0 de la mesure suivante.

**Pourquoi passer `time` aux instruments ?**
Le JavaScript n'est pas assez précis pour du rythme : un ralentissement de quelques
millisecondes s'entendrait. Tone.js programme chaque son sur l'horloge audio, en avance.

**Comment sont fabriqués les différents sons ?**
Synthèse soustractive (oscillateur + filtre : basse acid, pad), synthèse FM (piano électrique,
cloches), bruit filtré (caisse claire, charley, clap). Voir `instruments.ts`.

**Différence entre test unitaire et test d'intégration ?**
`music-theory.spec.ts` est unitaire : une fonction isolée, sans dépendance. `api.test.js` est plus
proche de l'intégration : on démarre la vraie application Express et on lui envoie de vraies
requêtes HTTP. Gemini et MongoDB sont absents, et c'est volontaire.

---

## 10. Limites connues et pistes d'amélioration

**Limites actuelles :**
- Les sons ont été vérifiés dans un navigateur de test (aucune erreur, chaque instrument se crée),
  mais pas **à l'oreille**. Réglez les volumes (`volume: -16`, etc.) dans `instruments.ts` selon vos goûts.
- Les comptes et les compositions ont été testés avec une base MongoDB en mémoire, pas encore
  avec Atlas : à faire une fois avec votre URI.
- Pas de « mot de passe oublié » ni de modification du profil. Le jeton dure 7 jours et reste
  dans `localStorage` (lisible par un script injecté : un cookie `httpOnly` serait plus sûr).
- Pas de limite du nombre de tentatives de connexion (on pourrait ajouter `express-rate-limit`).
- Le générateur local ne connaît que ses mots-clés. Un texte inconnu donne un genre au hasard.
- L'enregistrement dépend de `MediaRecorder` : le bouton est masqué si le navigateur ne l'a pas.
- Les visuels MilkDrop demandent WebGL 2 (tous les navigateurs récents). Sinon, un message
  remplace l'image. Certains presets sont lourds pour une petite carte graphique.
- Le pad XY ne se pilote qu'à la souris ou au doigt. Au clavier, le bouton « Filtre DJ » et
  le bouton « Echo throw » font la même chose.

**Pistes, de la plus simple à la plus ambitieuse :**
1. Ajouter des genres dans `genres.js` : ce ne sont que des données.
2. Boutons « mute » par piste (comme `mute_bass` / `mute_drums` dans Lyria).
3. Recettes de 2 mesures (32 pas) pour des rythmes plus longs.
4. Partager une composition : un champ `public` et une page « compositions de la communauté ».
5. Uploader les enregistrements audio sur le serveur (code du TP2) : l'enregistrement local existe déjà.
6. Deux platines et un crossfader : préparer la composition suivante sur une platine B, puis
   enchaîner. Il faut deux moteurs synchronisés sur le même Transport.
7. Contrôleur MIDI (Web MIDI, sous Chrome) : lier les boutons d'une vraie surface DJ aux réglages.
8. Mode « Lyria Live » : relayer le flux audio de Lyria RealTime par WebSocket. C'est le gros morceau.

---

## 11. Organisation du binôme (2 h par semaine)

Le code de base existe. Le travail consiste maintenant à **le comprendre, le tester,
le régler et l'enrichir**. Répartition conseillée :
- **Personne A, audio et frontend :** `audio-engine.service.ts`, `instruments.ts`,
  `music-theory.ts`, `pattern-tools.ts`, les composants ;
- **Personne B, backend et IA :** `app.js`, `recipe.js`, `generator.js`, `genres.js`,
  `gemini.js`, MongoDB, les tests backend.

Chacun présente sa partie à l'autre, puisque **les deux doivent pouvoir tout expliquer**.

| Semaine | Objectif (2 h) |
|---|---|
| 1 | Lancer le projet, obtenir la clé Gemini, lire ce document ensemble |
| 2 | A : écouter chaque son et régler les volumes. B : brancher MongoDB et tester comptes et compositions |
| 3 | Chacun explique sa partie à l'autre, avec ce document en appui |
| 4 | Ajouter 2 ou 3 genres dans `genres.js` (B) et un nouveau son dans `instruments.ts` (A) |
| 5 | Piste 2 (mute par piste) ou piste 3 (32 pas) |
| 6 | Un test de plus de chaque côté, et vérification dans l'onglet Network |
| 7 | Finitions visuelles et mobile, captures d'écran, rapport IA |
| 8 | Répétition de la démo et des réponses du §9 |

> **Usage de l'IA :** ce projet a été généré avec l'aide de Claude (Anthropic).
> Comme pour les TP, déclarez-le dans votre rapport, et assurez-vous de comprendre
> chaque fichier avant la soutenance.
