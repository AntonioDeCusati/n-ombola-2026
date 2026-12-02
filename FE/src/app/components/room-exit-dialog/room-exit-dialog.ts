import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { XmasDialog } from '../xmas-dialog/xmas-dialog';

/**
 * Cosa fare con la stanza quando il Banco esce:
 * - continuare la sessione: si esce, la stanza resta attiva e si può riprendere
 * - nuova sessione: la stanza attuale viene chiusa e se ne apre una nuova
 * - chiudere la stanza: la stanza viene chiusa e si torna alla Home
 * "Resta qui" (o Esc, o clic sullo sfondo) annulla.
 */
@Component({
  selector: 'app-room-exit-dialog',
  standalone: true,
  imports: [XmasDialog],
  templateUrl: './room-exit-dialog.html',
  styleUrl: './room-exit-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RoomExitDialog {
  readonly roomId = input.required<string>();
  readonly playerCount = input(0);

  readonly keepSession = output<void>();
  readonly newSession = output<void>();
  readonly closeRoom = output<void>();
  readonly stay = output<void>();
}
