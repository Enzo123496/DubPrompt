import jwt from "jsonwebtoken";

/**
 * Le secret qui signe les JWT reste côté serveur (backend/.env), jamais dans Angular.
 * Sans JWT_SECRET, un secret de développement est utilisé (server.js prévient au démarrage).
 * Il est lu à chaque appel : les tests peuvent ainsi le fixer avant de signer un jeton.
 */
const secret = () => process.env.JWT_SECRET || "dubprompt-development-secret";

/** Crée le jeton renvoyé à l'inscription et à la connexion. `sub` = identifiant MongoDB. */
export function signToken(user) {
  return jwt.sign({ sub: user.id }, secret(), { expiresIn: "7d" });
}

/**
 * Middleware des routes privées : il attend « Authorization: Bearer <jeton> »,
 * vérifie la signature et l'expiration, puis met l'identifiant dans req.userId.
 * On ne logue jamais le jeton : il permettrait de se faire passer pour l'utilisateur.
 */
export function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Connectez-vous pour accéder à vos compositions" });
  }
  try {
    req.userId = jwt.verify(header.slice(7), secret()).sub;
    next();
  } catch {
    res.status(401).json({ message: "Session expirée : reconnectez-vous" });
  }
}
