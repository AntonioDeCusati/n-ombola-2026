import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';

type Tone = 'magenta' | 'pine';

interface TreePlacement {
  x: number;
  y: number;
  scale: number;
}

interface GiftPlacement {
  x: number;
  y: number;
  scale: number;
  tone: Tone;
}

/**
 * Illustrazioni natalizie disegnate in SVG con i colori del tema.
 *
 * - `scene`: paesaggio innevato con alberi, pupazzo di neve e regali
 * - `tree`: un solo albero, per stati vuoti e piccoli spazi
 */
@Component({
  selector: 'app-xmas-scene',
  standalone: true,
  imports: [NgTemplateOutlet],
  templateUrl: './xmas-scene.html',
  styleUrl: './xmas-scene.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class XmasScene {
  readonly variant = input<'scene' | 'tree'>('scene');

  protected readonly trees: TreePlacement[] = [
    { x: 14, y: 30, scale: 0.66 },
    { x: 52, y: 48, scale: 0.44 },
    { x: 290, y: 26, scale: 0.72 },
    { x: 326, y: 50, scale: 0.42 },
  ];

  protected readonly gifts: GiftPlacement[] = [
    { x: 112, y: 96, scale: 0.42, tone: 'magenta' },
    { x: 132, y: 102, scale: 0.3, tone: 'pine' },
    { x: 222, y: 98, scale: 0.38, tone: 'pine' },
  ];

  // Palline dell'albero: posizione, colore e ritardo del lampeggio.
  protected readonly baubles = [
    { x: 44, y: 40, tone: 'magenta', delay: 0 },
    { x: 57, y: 62, tone: 'gold', delay: 0.6 },
    { x: 34, y: 68, tone: 'gold', delay: 1.2 },
    { x: 63, y: 90, tone: 'magenta', delay: 0.3 },
    { x: 34, y: 94, tone: 'magenta', delay: 0.9 },
    { x: 50, y: 99, tone: 'gold', delay: 1.5 },
  ];
}
