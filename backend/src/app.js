import path from "node:path";
import express from "express";
import mongoose from "mongoose";
import { Composition } from "./models/Composition.js";
import { User } from "./models/User.js";
import { requireAuth, signToken } from "./auth.js";
import { MAX_PROMPTS, parsePrompts, sanitizeRecipe } from "./recipe.js";
import { generateLocally, randomSeed } from "./generator.js";
import { generateWithGemini, hasGemini } from "./gemini.js";

/** Les comptes et les compositions ont besoin de MongoDB : sinon on répond 503 tout de suite. */
function requireDatabase(_req, res, next) {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ message: "Sauvegarde indisponible : MongoDB n'est pas configuré" });
  }
  next();
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Vérifie le formulaire d'inscription avant même de regarder la base (400 si invalide). */
function validateRegistration(req, res, next) {
  const { name, email, password } = req.body ?? {};
  const valid =
    typeof name === "string" && name.trim().length >= 2 && name.trim().length <= 40 &&
    typeof email === "string" && EMAIL.test(email.trim()) &&
    typeof password === "string" && password.length >= 8 && password.length <= 100;
  if (!valid) {
    return res.status(400).json({ message: "Nom (2 à 40 caractères), email valide et mot de passe de 8 caractères minimum requis" });
  }
  next();
}

/** Les champs d'une composition envoyés par le frontend, nettoyés comme une recette générée. */
function compositionFields(body) {
  return {
    name: body?.name,
    prompts: parsePrompts(body) ?? [],
    recipe: sanitizeRecipe(body?.recipe),
  };
}

/**
 * Construit l'application Express sans ouvrir de port (comme au TP) :
 * server.js l'utilise pour de vrai, les tests pour l'appeler sur un port libre.
 * Express 5 transmet automatiquement les erreurs des fonctions async au
 * gestionnaire d'erreurs : pas besoin de try/catch dans chaque route.
 *
 * staticDir : dossier du site Angular compilé (ng build). En production, un seul
 * serveur sert donc l'API et le site, à la même adresse : pas de CORS ni de proxy.
 */
export function createApp({ staticDir } = {}) {
  const app = express();

  app.use((req, res, next) => {
    const startedAt = Date.now();
    res.on("finish", () => {
      console.log(`[http] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - startedAt} ms)`);
    });
    next();
  });

  // Pas de CORS : en développement, Angular passe par le proxy (4200 → 3000).
  app.use(express.json({ limit: "20kb" }));

  /** Indique au frontend quel moteur d'IA est actif et si la sauvegarde marche. */
  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      ai: hasGemini() ? "gemini" : "local",
      db: mongoose.connection.readyState === 1,
    });
  });

  /**
   * Reçoit jusqu'à 8 styles pondérés et renvoie une recette jouable.
   * - seed : graine du hasard. Même graine + mêmes styles = même musique.
   * - live : true quand on bouge un curseur. On utilise alors le générateur local,
   *   instantané et gratuit, au lieu d'appeler Gemini à chaque mouvement.
   */
  app.post("/api/recipes/generate", async (req, res) => {
    const prompts = parsePrompts(req.body);
    if (!prompts) {
      return res.status(400).json({
        message: `Indiquez 1 à ${MAX_PROMPTS} styles, dont au moins un avec un texte et un poids > 0`,
      });
    }
    const seed = Number.isInteger(req.body.seed) ? req.body.seed : randomSeed();
    const live = req.body.live === true;

    if (hasGemini() && !live) {
      try {
        const raw = await generateWithGemini(prompts);
        console.log("[ia] Recette générée par Gemini");
        return res.json({ recipe: sanitizeRecipe(raw), source: "gemini", seed });
      } catch (error) {
        // Quota dépassé, réseau coupé, JSON invalide… l'application continue
        // de fonctionner avec le générateur local.
        console.error("[ia] Échec de Gemini, utilisation du générateur local :", error.message);
        return res.json({
          recipe: generateLocally(prompts, seed),
          source: "local",
          seed,
          warning: "Gemini n'a pas répondu : recette créée par le générateur local.",
        });
      }
    }

    res.json({ recipe: generateLocally(prompts, seed), source: "local", seed });
  });

  /* ---------- Comptes (même principe qu'au TP1) ---------- */

  app.post("/api/auth/register", validateRegistration, requireDatabase, async (req, res) => {
    const email = req.body.email.trim().toLowerCase();
    if (await User.exists({ email })) {
      return res.status(409).json({ message: "Cet email a déjà un compte : connectez-vous" });
    }
    // Le mot de passe est haché par le hook pre("validate") du modèle User.
    const user = await User.create({ name: req.body.name, email, password: req.body.password });
    console.log(`[auth] Compte créé : ${user.id}`);
    res.status(201).json({ token: signToken(user), user: user.toPublic() });
  });

  app.post("/api/auth/login", requireDatabase, async (req, res) => {
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const user = await User.findOne({ email }).select("+passwordHash");
    // Même message que l'email existe ou non : on ne dit pas quels comptes existent.
    if (!user || !(await user.verifyPassword(String(req.body?.password ?? "")))) {
      return res.status(401).json({ message: "Email ou mot de passe incorrect" });
    }
    console.log(`[auth] Connexion : ${user.id}`);
    res.json({ token: signToken(user), user: user.toPublic() });
  });

  /** Profil de l'utilisateur du jeton : le frontend l'appelle au chargement pour rester connecté. */
  app.get("/api/users/me", requireAuth, requireDatabase, async (req, res) => {
    const user = await User.findById(req.userId);
    if (!user) return res.status(401).json({ message: "Compte introuvable : reconnectez-vous" });
    res.json(user.toPublic());
  });

  /* ---------- Compositions : chacun ne voit et ne modifie que les siennes ---------- */

  app.get("/api/compositions", requireAuth, requireDatabase, async (req, res) => {
    const compositions = await Composition.find({ ownerId: req.userId }).sort({ updatedAt: -1 }).limit(100);
    res.json(compositions);
  });

  app.post("/api/compositions", requireAuth, requireDatabase, async (req, res) => {
    const composition = await Composition.create({ ...compositionFields(req.body), ownerId: req.userId });
    console.log(`[compositions] Créée : ${composition.id} (par ${req.userId})`);
    res.status(201).json(composition);
  });

  /** Réenregistre une composition existante (même nom ou nouveau nom, nouvelle recette). */
  app.put("/api/compositions/:id", requireAuth, requireDatabase, async (req, res) => {
    // Le filtre contient ownerId : la composition d'un autre est « introuvable » (404).
    const composition = await Composition.findOneAndUpdate(
      { _id: req.params.id, ownerId: req.userId },
      compositionFields(req.body),
      { returnDocument: "after", runValidators: true },
    );
    if (!composition) return res.status(404).json({ message: "Composition introuvable" });
    console.log(`[compositions] Mise à jour : ${composition.id}`);
    res.json(composition);
  });

  app.delete("/api/compositions/:id", requireAuth, requireDatabase, async (req, res) => {
    const composition = await Composition.findOneAndDelete({ _id: req.params.id, ownerId: req.userId });
    if (!composition) return res.status(404).json({ message: "Composition introuvable" });
    console.log(`[compositions] Supprimée : ${composition.id}`);
    res.status(204).end();
  });

  // Une route /api inconnue reste une erreur JSON, jamais la page du site.
  app.use("/api", (_req, res) => {
    res.status(404).json({ message: "Route inconnue" });
  });

  if (staticDir) {
    app.use(express.static(staticDir));
    // Toute autre page GET renvoie l'application Angular (une seule page).
    app.use((req, res, next) => {
      if (req.method !== "GET") return next();
      res.sendFile(path.join(staticDir, "index.html"));
    });
  }

  /** Gestionnaire central des erreurs. */
  app.use((error, _req, res, _next) => {
    if (error?.name === "ValidationError") {
      return res.status(400).json({ message: "Données invalides : le nom est obligatoire (60 caractères max)" });
    }
    if (error?.code === 11000) {
      // Deux inscriptions simultanées avec le même email : l'index unique de MongoDB tranche.
      return res.status(409).json({ message: "Cet email a déjà un compte : connectez-vous" });
    }
    if (error?.name === "CastError") {
      return res.status(404).json({ message: "Ressource inconnue" });
    }
    if (error?.type === "entity.parse.failed") {
      return res.status(400).json({ message: "JSON invalide" });
    }
    console.error("[error]", error);
    res.status(500).json({ message: "Erreur interne du serveur" });
  });

  return app;
}
