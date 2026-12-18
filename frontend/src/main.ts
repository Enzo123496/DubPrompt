import { bootstrapApplication } from '@angular/platform-browser';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { AppComponent } from './app/app';
import { authInterceptor } from './app/shared/interceptors/auth.interceptor';
import * as Tone from 'tone';

// Mémoire tampon audio plus grande : sur Windows et Android, la valeur par défaut
// (la plus courte possible) fait craquer le son dès que l'appareil est un peu chargé.
// Créé avant tout son, le contexte reste en pause jusqu'au clic sur Play.
Tone.setContext(new Tone.Context({ latencyHint: 'playback' }));

bootstrapApplication(AppComponent, {
  providers: [provideHttpClient(withInterceptors([authInterceptor]))],
}).catch(console.error);
