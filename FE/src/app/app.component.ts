import { Component, inject } from '@angular/core';
import { SoundService } from './services/sound.service';
import { RouterOutlet } from '@angular/router';
import { Snowfall } from './components/snowfall/snowfall';

@Component({
  selector: 'app-root',
  standalone: true,
  templateUrl: `./app.component.html`,
  styleUrl:'./app.component.scss',
  imports: [RouterOutlet, Snowfall],

})
export class AppComponent {
  constructor() {
    // Creato subito, così anche i primi tocchi (es. l'ingresso in stanza) sbloccano l'audio.
    inject(SoundService);
  }
}
