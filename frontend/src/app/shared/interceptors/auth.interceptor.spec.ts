import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from '../services/auth.service';
import { authInterceptor } from './auth.interceptor';

describe('authInterceptor', () => {
  let http: HttpClient;
  let controller: HttpTestingController;
  let auth: AuthService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    auth.token.set('jeton-de-test');
    auth.currentUser.set({ id: '1', name: 'Zoé', email: 'zoe@example.com', createdAt: '' });
  });

  afterEach(() => controller.verify());

  it('ajoute le jeton aux requêtes vers /api, pas aux autres sites', () => {
    http.get('/api/compositions').subscribe();
    http.get('https://cdn.example.com/modele.task').subscribe();
    expect(controller.expectOne('/api/compositions').request.headers.get('Authorization')).toBe('Bearer jeton-de-test');
    expect(controller.expectOne('https://cdn.example.com/modele.task').request.headers.has('Authorization')).toBe(false);
  });

  it('déconnecte quand le serveur répond 401 (jeton expiré)', () => {
    http.get('/api/compositions').subscribe({ error: () => {} });
    controller.expectOne('/api/compositions').flush({ message: 'Session expirée' }, { status: 401, statusText: 'Unauthorized' });
    expect(auth.token()).toBeNull();
    expect(auth.loggedIn()).toBe(false);
  });
});
