import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * Pallina dell'albero con l'ultimo numero estratto.
 * A ogni nuovo numero la pallina viene ricreata, quindi scende di nuovo
 * appesa al suo filo e dondola.
 *
 * La dimensione si regola dal genitore con `--bauble-size`.
 */
@Component({
  selector: 'app-number-bauble',
  standalone: true,
  templateUrl: './number-bauble.html',
  styleUrl: './number-bauble.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-live': 'polite' },
})
export class NumberBauble {
  readonly number = input<number | null>(null);
  /** La pallina arriva in volo dall'urna: atterra invece di scendere dal filo. */
  readonly landed = input(false);
}
