import { ChangeDetectionStrategy, Component, input } from '@angular/core';

interface Flake {
  left: number;
  size: number;
  duration: number;
  delay: number;
  drift: number;
  opacity: number;
  crystal: boolean;
}

const FLAKE_COUNT = 36;

function between(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/**
 * Sfondo dell'app con neve che cade.
 * Sta dietro ai contenuti (vedi AppComponent), quindi non copre mai
 * cartelle e tabellone.
 */
@Component({
  selector: 'app-snowfall',
  standalone: true,
  templateUrl: './snowfall.html',
  styleUrl: './snowfall.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.night]': 'night()' },
})
export class Snowfall {
  /** Cielo notturno con fiocchi luminosi, per la schermata di chiusura. */
  readonly night = input(false);

  protected readonly flakes: Flake[] = Array.from({ length: FLAKE_COUNT }, (_, i) => {
    // Un fiocco su quattro è un cristallo disegnato, gli altri sono soffici puntini.
    const crystal = i % 4 === 0;
    const duration = between(11, 22);

    return {
      left: between(0, 100),
      size: crystal ? between(14, 22) : between(4, 9),
      duration,
      // Ritardo negativo: all'apertura la neve è già distribuita sullo schermo.
      delay: -between(0, duration),
      drift: between(-60, 60),
      opacity: between(0.55, 0.95),
      crystal,
    };
  });
}
