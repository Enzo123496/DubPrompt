import { Component, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthService } from '../../shared/services/auth.service';

type Mode = 'login' | 'register';

/**
 * Connexion / inscription, puis le compte connecté et « Se déconnecter ».
 * Comme les pages de login du TP1, le composant passe par AuthService, jamais par HttpClient.
 */
@Component({
  selector: 'app-account',
  templateUrl: './account.html',
  styleUrl: './account.css',
})
export class AccountComponent {
  readonly auth = inject(AuthService);

  readonly mode = signal<Mode>('login');
  readonly name = signal('');
  readonly email = signal('');
  readonly password = signal('');
  readonly pending = signal(false);
  readonly error = signal('');

  setMode(mode: Mode): void {
    this.mode.set(mode);
    this.error.set('');
  }

  set(field: 'name' | 'email' | 'password', event: Event): void {
    this[field].set((event.target as HTMLInputElement).value);
  }

  submit(): void {
    if (this.pending()) return;
    const email = this.email().trim();
    const request =
      this.mode() === 'register'
        ? this.auth.register(this.name().trim(), email, this.password())
        : this.auth.login(email, this.password());

    this.pending.set(true);
    this.error.set('');
    request.subscribe({
      next: () => {
        this.pending.set(false);
        this.password.set(''); // on ne garde pas le mot de passe en mémoire
      },
      error: (error: HttpErrorResponse) => {
        this.pending.set(false);
        this.error.set(error.error?.message ?? 'Serveur injoignable');
      },
    });
  }
}
