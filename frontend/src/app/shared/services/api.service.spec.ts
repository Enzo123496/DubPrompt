import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DEFAULT_RECIPE } from '../models/recipe.model';
import { ApiService } from './api.service';

// HttpTestingController remplace le vrai réseau : aucun backend n'est nécessaire.
describe('ApiService', () => {
  let service: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify()); // échoue si une requête inattendue a été envoyée

  it('generate() envoie les styles, la graine et le mode en POST', () => {
    const prompts = [{ text: 'dub', weight: 1 }];
    let source = '';
    service.generate(prompts, 42, true).subscribe((response) => (source = response.source));

    const request = http.expectOne('/api/recipes/generate');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ prompts, seed: 42, live: true });
    request.flush({ recipe: DEFAULT_RECIPE, source: 'local', seed: 42 });

    expect(source).toBe('local');
  });

  it('updateComposition() envoie le nom, les styles et la recette en PUT', () => {
    const prompts = [{ text: 'dub', weight: 1 }];
    service.updateComposition('abc', 'Ma compo', prompts, DEFAULT_RECIPE).subscribe();
    const request = http.expectOne('/api/compositions/abc');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ name: 'Ma compo', prompts, recipe: DEFAULT_RECIPE });
    request.flush({});
  });

  it('deleteComposition() appelle DELETE /api/compositions/:id', () => {
    service.deleteComposition('abc').subscribe();
    const request = http.expectOne('/api/compositions/abc');
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: 'No Content' });
  });
});
