import { inject } from '@angular/core';
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';

/**
 * Ajoute « Authorization: Bearer <jeton> » aux requêtes vers notre API (comme au TP1).
 * Si le serveur répond 401 alors qu'on envoyait un jeton, celui-ci est expiré ou invalide :
 * on déconnecte, et le panneau « Mes compositions » réaffiche le formulaire de connexion.
 */
export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  const token = auth.token();
  const toApi = request.url.startsWith('/api/');

  const req = token && toApi ? request.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : request;

  return next(req).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status === 401 && token && toApi) auth.logout();
      return throwError(() => error);
    }),
  );
};
