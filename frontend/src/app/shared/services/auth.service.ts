import { computed, inject, Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { tap } from 'rxjs';
import { AuthResponse, User } from '../models/user.model';

const TOKEN_KEY = 'dubprompt.token';

/** Lecture / écriture du jeton protégées : le stockage peut être bloqué (navigation privée…). */
function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Sans stockage, on reste connecté jusqu'au rechargement de la page.
  }
}

/**
 * Inscription, connexion et utilisateur courant (même organisation qu'au TP1).
 * Le jeton est gardé dans localStorage pour rester connecté après un rechargement ;
 * authInterceptor l'ajoute ensuite à chaque requête vers /api.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);

  readonly token = signal<string | null>(readToken());
  readonly currentUser = signal<User | null>(null);
  readonly loggedIn = computed(() => this.currentUser() !== null);

  register(name: string, email: string, password: string) {
    return this.http
      .post<AuthResponse>('/api/auth/register', { name, email, password })
      .pipe(tap((response) => this.store(response)));
  }

  login(email: string, password: string) {
    return this.http
      .post<AuthResponse>('/api/auth/login', { email, password })
      .pipe(tap((response) => this.store(response)));
  }

  /** Au chargement : vérifie que le jeton gardé est encore valable et récupère le profil. */
  restore() {
    return this.http.get<User>('/api/users/me').pipe(tap((user) => this.currentUser.set(user)));
  }

  logout(): void {
    writeToken(null);
    this.token.set(null);
    this.currentUser.set(null);
  }

  private store(response: AuthResponse): void {
    writeToken(response.token);
    this.token.set(response.token);
    this.currentUser.set(response.user);
  }
}
