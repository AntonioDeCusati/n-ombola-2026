import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { WinType } from '../../models/tombola.models';
import { FinaleWin } from '../../utils/xmas';
import { WinTypePipe } from '../../utils/win-type.pipe';
import { LightGarland } from '../light-garland/light-garland';
import { Snowfall } from '../snowfall/snowfall';
import { XmasScene } from '../xmas-scene/xmas-scene';

/**
 * Schermata di chiusura della tombola, uguale per Banco e Giocatori:
 * gli auguri di Natale e l'albo d'oro delle vincite.
 *
 * I pulsanti vanno nel contenuto con l'attributo `finale-actions`:
 *
 *   <app-christmas-finale [wins]="...">
 *     <div finale-actions> <button>…</button> </div>
 *   </app-christmas-finale>
 */
@Component({
  selector: 'app-christmas-finale',
  standalone: true,
  imports: [Snowfall, LightGarland, XmasScene, WinTypePipe],
  templateUrl: './christmas-finale.html',
  styleUrl: './christmas-finale.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChristmasFinale {
  readonly wins = input<FinaleWin[]>([]);

  /** Le vincite raggruppate per premio: in caso di pari merito i nomi stanno insieme. */
  protected readonly prizes = computed(() => {
    const byType = new Map<WinType, FinaleWin[]>();

    for (const win of this.wins()) {
      byType.set(win.type, [...(byType.get(win.type) ?? []), win]);
    }

    return [...byType].map(([type, winners]) => ({ type, winners }));
  });
}
