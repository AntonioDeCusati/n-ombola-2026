import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Player } from '../../models/tombola.models';
import { PlayerTree } from '../player-tree/player-tree';

/**
 * Sala d'attesa sul telefono, finché il Banco non avvia la partita: la propria
 * pallina è sull'albero insieme a quelle di chi è già entrato.
 */
@Component({
  selector: 'app-waiting-room',
  standalone: true,
  templateUrl: './waiting-room.html',
  styleUrl: './waiting-room.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PlayerTree],
})
export class WaitingRoom {
  readonly players = input.required<Player[]>();
  readonly playerId = input<string | null>(null);
  readonly playerName = input<string | null>(null);
  readonly cartellaId = input<number>();

  protected readonly firstName = computed(() => this.playerName()?.trim().split(' ')[0] ?? '');

  protected readonly crowd = computed(() => {
    const count = this.players().length;
    return count > 1 ? `Siete in ${count} sull'albero.` : 'Per ora sull\'albero ci sei solo tu.';
  });
}
