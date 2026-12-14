/** Données publiques d'un compte, renvoyées par l'API (jamais le mot de passe). */
export interface User {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

/** Réponse de l'inscription et de la connexion. */
export interface AuthResponse {
  token: string;
  user: User;
}
