import { DOCUMENT, Injectable, inject } from '@angular/core';
import confetti from 'canvas-confetti';
import { WinType } from '../models/tombola.models';

// Stessi colori del tema natalizio (vedi styles.scss).
const XMAS_COLORS = ['#ec008c', '#ff2ea5', '#17603a', '#1f8a4c', '#e8a400', '#ffffff'];

// Sopra le modali di vincita (z-index 99999).
const Z_INDEX = 100000;

@Injectable({ providedIn: 'root' })
export class CelebrationService {
  private readonly document = inject(DOCUMENT);
  private snowflake?: confetti.Shape;

  /**
   * Lancia i coriandoli per una vincita confermata.
   * `highlight` rende l'effetto più ricco: per il vincitore stesso
   * e per lo schermo del Banco.
   */
  celebrate(winType: WinType, highlight = false): void {
    if (winType === 'tombola') {
      this.grandFinale();
      return;
    }

    this.burst(highlight ? 160 : 80);

    if (highlight) {
      setTimeout(() => this.sideCannons(), 250);
    }
  }

  private burst(particleCount: number): void {
    this.fire({
      particleCount,
      spread: 80,
      startVelocity: 45,
      origin: { x: 0.5, y: 0.6 },
    });
  }

  private sideCannons(): void {
    this.fire({ particleCount: 60, angle: 60, spread: 60, origin: { x: 0, y: 0.75 } });
    this.fire({ particleCount: 60, angle: 120, spread: 60, origin: { x: 1, y: 0.75 } });
  }

  /**
   * Tombola: tre secondi di cannoni laterali, stelle che piovono dall'alto
   * e la slitta che attraversa lo schermo.
   */
  private grandFinale(): void {
    const end = Date.now() + 3000;

    this.sleighRide();

    const frame = () => {
      this.fire({ particleCount: 4, angle: 60, spread: 55, origin: { x: 0, y: 0.7 } });
      this.fire({ particleCount: 4, angle: 120, spread: 55, origin: { x: 1, y: 0.7 } });

      if (Date.now() < end) {
        requestAnimationFrame(frame);
      }
    };

    this.burst(200);
    frame();

    // Fuochi d'artificio che scoppiano in punti diversi del cielo.
    const fireworks = setInterval(() => {
      if (Date.now() > end) {
        clearInterval(fireworks);
        return;
      }

      this.fire({
        particleCount: 40,
        startVelocity: 28,
        spread: 360,
        ticks: 70,
        gravity: 0.8,
        origin: { x: 0.15 + Math.random() * 0.7, y: 0.1 + Math.random() * 0.35 },
      });
    }, 280);

    setTimeout(() => {
      this.fire({
        particleCount: 120,
        spread: 160,
        startVelocity: 30,
        gravity: 0.6,
        scalar: 1.3,
        origin: { x: 0.5, y: 0 },
      });
    }, 700);
  }

  /** Stile e animazione in `.xmas-sleigh` (styles.scss). */
  private sleighRide(): void {
    // Senza animazione non arriverebbe mai `animationend` per rimuoverla.
    if (this.document.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const sleigh = this.document.createElement('div');
    sleigh.className = 'xmas-sleigh';
    sleigh.setAttribute('aria-hidden', 'true');
    // Le renne davanti, poi Babbo Natale seduto sulla slitta.
    const seat = this.document.createElement('span');
    seat.className = 'xmas-sleigh-seat';

    const santa = this.document.createElement('span');
    santa.className = 'xmas-santa';
    santa.textContent = '🎅';

    const sled = this.document.createElement('span');
    sled.className = 'xmas-sled';
    sled.textContent = '🛷';

    seat.append(santa, sled);
    sleigh.append('🦌🦌', seat, '✨');
    sleigh.addEventListener('animationend', () => sleigh.remove(), { once: true });
    this.document.body.appendChild(sleigh);
  }

  private fire(options: confetti.Options): void {
    confetti({
      colors: XMAS_COLORS,
      shapes: ['circle', 'square', 'star', this.getSnowflake()],
      zIndex: Z_INDEX,
      disableForReducedMotion: true,
      ...options,
    });
  }

  private getSnowflake(): confetti.Shape {
    this.snowflake ??= confetti.shapeFromText({ text: '❄️', scalar: 2 });
    return this.snowflake;
  }
}
