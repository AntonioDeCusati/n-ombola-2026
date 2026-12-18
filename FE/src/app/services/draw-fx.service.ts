import { DOCUMENT, Injectable, inject } from '@angular/core';
import { REVEAL_MS, SnowGlobe } from './snow-globe';

/** Durata del mescolamento prima che la pallina esca. */
const SPIN_MS = 1600;

/** Il numero resta in primo piano il tempo di leggerlo, prima del volo. */
const HOLD_MS = 900;

/**
 * Durata dell'estrazione dall'urna sul Banco (mescolamento, primo piano, pausa,
 * volo 900 ms): i telefoni aspettano tanto prima di mostrare il numero, così
 * non lo svelano prima del proiettore. Va tenuta allineata a release() e fly().
 */
export const DRAW_FX_MS = SPIN_MS + REVEAL_MS + HOLD_MS + 900;

/**
 * Effetti "wow" del proiettore e del telefono: urna fisica (Matter.js),
 * volo della pallina, countdown d'avvio e titolo che esplode (GSAP).
 *
 * Le librerie si caricano solo al primo uso, così non pesano sull'avvio
 * dell'app. Ogni effetto è un livello creato su `document.body`, fuori dai
 * template Angular (come la slitta di CelebrationService); stili in styles.scss.
 * Con "riduci movimento" o se una libreria non si carica, gli effetti si
 * saltano e il gioco procede subito.
 */
@Injectable({ providedIn: 'root' })
export class DrawFxService {
  private readonly document = inject(DOCUMENT);

  private get reducedMotion(): boolean {
    return !!this.document.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private gsap() {
    return import('gsap').then((m) => m.gsap).catch(() => null);
  }

  /**
   * Estrazione dall'urna: le palline non ancora uscite si mescolano, esce `n`
   * e vola fino a `target` (la pallina dell'ultimo estratto). Si risolve
   * quando la pallina è atterrata; `true` se l'animazione è stata mostrata.
   */
  async drawFromUrn(n: number, drawn: readonly number[], target: HTMLElement | null): Promise<boolean> {
    // Scheda nascosta: il browser ferma i fotogrammi e l'animazione non finirebbe.
    if (this.reducedMotion || !target || this.document.hidden) {
      return false;
    }

    const [Matter, gsap] = await Promise.all([
      import('matter-js').then((m) => (m as unknown as { default?: typeof import('matter-js') }).default ?? m).catch(() => null),
      this.gsap(),
    ]);

    if (!Matter || !gsap) {
      return false;
    }

    const layer = this.document.createElement('div');
    layer.className = 'fx-urn';
    layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML = `<canvas></canvas><p class="fx-urn-text">Si mescola…</p>`;
    this.document.body.appendChild(layer);

    const canvas = layer.querySelector('canvas')!;
    const urn = new SnowGlobe(Matter, canvas, drawn);
    gsap.fromTo(layer, { opacity: 0 }, { opacity: 1, duration: 0.3 });

    try {
      await urn.spin(SPIN_MS);
      const exit = await urn.release(n);
      layer.querySelector('.fx-urn-text')!.textContent = `È uscito il ${n}!`;
      layer.classList.add('done');
      await wait(HOLD_MS);

      urn.hideExitBall();
      gsap.to(layer, { opacity: 0, duration: 0.35 });
      await this.fly(gsap, n, exit, target);
      return true;
    } finally {
      urn.stop();
      layer.remove();
    }
  }

  /** Volo ad arco dalla bocca dell'urna alla pallina dell'ultimo estratto. */
  private fly(gsap: GSAP, n: number, from: { x: number; y: number; d: number }, target: HTMLElement): Promise<void> {
    const rect = target.getBoundingClientRect();
    const size = rect.width;
    const ball = this.document.createElement('div');

    ball.className = `fx-fly${n % 2 === 0 ? ' pine' : ''}`;
    ball.style.cssText = `left:${rect.left}px;top:${rect.top}px;width:${size}px;height:${size}px;font-size:${size * 0.42}px`;
    ball.textContent = String(n);
    this.document.body.appendChild(ball);

    const dx = from.x - (rect.left + size / 2);
    const dy = from.y - (rect.top + size / 2);

    return new Promise((resolve) => {
      gsap.set(ball, { x: dx, y: dy, scale: from.d / size });
      gsap
        .timeline({
          onComplete: () => {
            ball.remove();
            resolve();
          },
        })
        .to(ball, { x: 0, duration: 0.9, ease: 'power1.inOut' }, 0)
        .to(ball, { y: Math.min(dy, 0) - size * 0.5, duration: 0.4, ease: 'power2.out' }, 0)
        .to(ball, { y: 0, duration: 0.5, ease: 'power2.in' }, 0.4)
        .to(ball, { scale: 1, duration: 0.9, ease: 'power2.in' }, 0);
    });
  }

  /** "3, 2, 1… Si parte!" a tutto schermo. `onTick` a ogni numero (per il suono). */
  async countdown(onTick?: () => void): Promise<void> {
    // A schermo spento il browser ferma i fotogrammi: il conto non finirebbe.
    const gsap = this.reducedMotion || this.document.hidden ? null : await this.gsap();

    if (!gsap) {
      return;
    }

    const layer = this.document.createElement('div');
    layer.className = 'fx-countdown';
    layer.setAttribute('aria-live', 'polite');
    this.document.body.appendChild(layer);

    await new Promise<void>((resolve) => {
      const tl = gsap.timeline({
        onComplete: () => {
          layer.remove();
          resolve();
        },
      });

      tl.fromTo(layer, { opacity: 0 }, { opacity: 1, duration: 0.25 });

      ['3', '2', '1', 'Si parte!'].forEach((text, i) => {
        const el = this.document.createElement('b');
        el.textContent = text;
        el.style.opacity = '0';
        layer.appendChild(el);

        tl.fromTo(
          el,
          { scale: 2.6, opacity: 0, rotation: -12 },
          { scale: 1, opacity: 1, rotation: 0, duration: 0.45, ease: 'back.out(2)', onStart: onTick },
          i * 0.85 + 0.1,
        ).to(el, { scale: 0.5, opacity: 0, duration: 0.3, ease: 'power2.in' }, i * 0.85 + (i === 3 ? 1.2 : 0.6));
      });

      tl.to(layer, { opacity: 0, duration: 0.35 });
    });
  }

  /**
   * Le lettere di `el` arrivano da punti sparsi e si ricompongono.
   * Il testo viene diviso in lettere qui; il lettore di schermo legge `aria-label`.
   */
  async explodeTitle(el: HTMLElement | null): Promise<void> {
    if (!el || this.reducedMotion) {
      return;
    }

    const gsap = await this.gsap();
    const text = el.textContent?.trim() ?? '';

    if (!gsap || !text || el.dataset['exploded'] === text) {
      return;
    }

    el.dataset['exploded'] = text;
    el.setAttribute('aria-label', text);
    el.innerHTML = '';

    const letters = [...text].map((char) => {
      const span = this.document.createElement('span');
      span.textContent = char === ' ' ? ' ' : char;
      span.style.display = 'inline-block';
      span.setAttribute('aria-hidden', 'true');
      el.appendChild(span);
      return span;
    });

    const spread = Math.min(this.document.defaultView?.innerWidth ?? 800, 1200) * 0.4;
    const random = gsap.utils.random;

    gsap.fromTo(
      letters,
      {
        x: () => random(-spread, spread),
        y: () => random(-spread * 0.6, spread * 0.6),
        rotation: () => random(-200, 200),
        scale: 0,
        opacity: 0,
      },
      { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1, duration: 1.1, ease: 'back.out(1.5)', stagger: 0.05 },
    );
  }
}

type GSAP = typeof import('gsap').gsap;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
