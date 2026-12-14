import mongoose from "mongoose";
import { createApp } from "./app.js";
import { hasGemini } from "./gemini.js";

const port = process.env.PORT || 3000;
const uri = process.env.MONGODB_URI;

// MongoDB est facultatif : sans base, seuls les comptes et la sauvegarde des compositions sont désactivés.
if (uri) {
  try {
    await mongoose.connect(uri);
    console.log("[startup] Connecté à MongoDB");
  } catch (error) {
    console.error("[startup] Connexion MongoDB impossible, comptes et sauvegarde désactivés :", error.message);
  }
} else {
  console.warn("[startup] MONGODB_URI absent : comptes et sauvegarde désactivés");
}

if (!process.env.JWT_SECRET) {
  console.warn("[startup] JWT_SECRET absent : secret de développement utilisé (à définir dans backend/.env)");
}

console.log(
  hasGemini()
    ? `[startup] IA : Gemini (${process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"})`
    : "[startup] IA : pas de GEMINI_API_KEY, générateur local utilisé",
);

const server = createApp().listen(port, () => {
  console.log(`DubPrompt API : http://localhost:${port}/api/health`);
});

server.on("error", (error) => {
  console.error(`[startup] Impossible d'écouter sur le port ${port}`, error);
});
