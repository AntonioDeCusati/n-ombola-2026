import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Player } from '../../models/tombola.models';
import { playerAvatar } from '../../utils/xmas';

/** Rami dell'albero (coordinate del viewBox 400×480), nell'ordine in cui si riempiono. */
const SLOTS: readonly [number, number][] = [
  [200, 388], [110, 272], [290, 272], [200, 205], [70, 400], [330, 400], [160, 158], [240, 158],
  [150, 330], [250, 330], [135, 392], [265, 392], [170, 262], [230, 262], [200, 118], [200, 312],
];

/** Il posto più in vista, al centro dell'albero: va al giocatore in evidenza. */
const CENTER_SLOT = 3;
/** Gli altri posti, lasciando per ultimi quelli che coprirebbero il centro o ne sarebbero coperti. */
const AROUND_CENTER = [0, 1, 2, 4, 5, 14, 8, 9, 10, 11, 12, 13, 6, 7, 15];

const COLORS = ['var(--xmas-magenta)', 'var(--xmas-pine-bright)', 'var(--xmas-gold)', 'var(--xmas-ice)'];

/** Festoni: punto iniziale, punto di controllo, punto finale, numero di lucine. */
const GARLANDS: readonly number[][] = [
  [138, 135, 200, 165, 262, 140, 7],
  [105, 235, 200, 282, 300, 250, 9],
  [70, 355, 200, 408, 335, 370, 11],
];

const quad = (a: number, b: number, c: number, t: number) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * b + t * t * c;

/**
 * Albero di Natale della lobby: ogni giocatore che entra è una pallina appesa
 * a un ramo, che cade e dondola. Oltre i 16 posti compare "+N".
 */
@Component({
  selector: 'app-player-tree',
  standalone: true,
  templateUrl: './player-tree.html',
  styleUrl: './player-tree.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlayerTree {
  readonly players = input<Player[]>([]);
  /** Il giocatore da mettere in evidenza: la sua pallina è sempre al centro dell'albero. */
  readonly highlightId = input<string | null>(null);
  /** Sugli schermi stretti, con l'albero affollato, resta solo il nome in evidenza. */
  readonly quietNames = input(false);

  protected readonly garlands = GARLANDS.map(([x0, y0, x1, y1, x2, y2]) => `M${x0} ${y0} Q${x1} ${y1} ${x2} ${y2}`);

  protected readonly lights = GARLANDS.flatMap(([x0, y0, x1, y1, x2, y2, count]) =>
    Array.from({ length: count }, (_, i) => {
      const t = (i + 0.5) / count;
      return {
        x: quad(x0, x1, x2, t),
        y: quad(y0, y1, y2, t),
        color: ['#e8a400', '#ffffff', '#ff2ea5'][i % 3],
        delay: -((i * 7) % 16) / 10,
      };
    }),
  );

  protected readonly star = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 9 : 22;
    return `${(200 + Math.cos(a) * r).toFixed(1)},${(30 + Math.sin(a) * r).toFixed(1)}`;
  }).join(' ');

  protected readonly baubles = computed(() => {
    const players = this.players();
    const mine = players.find((player) => player.id === this.highlightId());
    const others = players.filter((player) => player !== mine);
    const shown = others.slice(0, SLOTS.length - (mine ? 1 : 0));
    const free = mine ? AROUND_CENTER : SLOTS.map((_, slot) => slot);

    const hang = (player: Player, slot: number) => ({
      player,
      mine: player === mine,
      avatar: playerAvatar(player.cartellaId),
      firstName: player === mine ? 'Tu' : player.name.split(' ')[0],
      left: SLOTS[slot][0] / 4,
      top: SLOTS[slot][1] / 4.8,
      color: COLORS[slot % COLORS.length],
    });

    const baubles = shown.map((player, i) => hang(player, free[i]));
    return mine ? [...baubles, hang(mine, CENTER_SLOT)] : baubles;
  });

  protected readonly extra = computed(() => Math.max(0, this.players().length - SLOTS.length));
}
