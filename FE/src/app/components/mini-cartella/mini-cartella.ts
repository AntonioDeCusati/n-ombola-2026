import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Cartella } from '../../models/tombola.models';

/**
 * Cartella in miniatura per la verifica di una vincita.
 * Mostra quali numeri sono usciti e evidenzia la riga vincente
 * (tutta la cartella per la tombola, dove `winRow` è null).
 */
@Component({
  selector: 'app-mini-cartella',
  standalone: true,
  templateUrl: './mini-cartella.html',
  styleUrl: './mini-cartella.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MiniCartella {
  readonly cartella = input.required<Cartella>();
  readonly extracted = input<number[]>([]);
  readonly winRow = input<number | null>(null);

  private readonly extractedSet = computed(() => new Set(this.extracted()));

  /** I numeri da leggere alla sala: quelli della riga vincente, o tutti per la tombola. */
  protected readonly winningNumbers = computed(() => {
    const row = this.winRow();
    const { grid, numbers } = this.cartella();

    return row === null ? numbers : grid[row].filter((n): n is number => n !== null);
  });

  protected isHit(value: number | null): boolean {
    return value !== null && this.extractedSet().has(value);
  }

  protected isWinRow(rowIndex: number): boolean {
    const row = this.winRow();
    return row === null || row === rowIndex;
  }
}
