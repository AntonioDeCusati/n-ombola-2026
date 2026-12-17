import { ChangeDetectionStrategy, Component } from '@angular/core';

// Abbastanza lampadine da coprire anche uno schermo 4K (una ogni 64px).
const BULB_COUNT = 60;

/**
 * Ghirlanda di lucine che lampeggiano, da mettere in cima
 * agli schermi proiettati del Banco.
 */
@Component({
  selector: 'app-light-garland',
  standalone: true,
  templateUrl: './light-garland.html',
  styleUrl: './light-garland.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
})
export class LightGarland {
  protected readonly bulbs = Array.from({ length: BULB_COUNT }, (_, i) => i);
}
