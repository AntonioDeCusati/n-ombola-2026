import {
  ApplicationRef,
  DOCUMENT,
  EnvironmentInjector,
  Injectable,
  createComponent,
  inject,
} from '@angular/core';
import { Snowfall } from '../components/snowfall/snowfall';
import { DROP_MS, PAUSE_MS, REVEAL_MS, SnowGlobe } from './snow-globe';

/** Durata del mescolamento prima che la pallina esca. */
const SPIN_MS = 1700;

/** Il numero resta in primo piano il tempo di leggerlo, prima del volo. */
const HOLD_MS = 900;

/** Volo dal globo alla pallina dell'ultimo estratto. */
const FLY_MS = 1100;

/**
 * Durata dell'estrazione dall'urna sul Banco (mescolamento, discesa sullo scivolo,
 * primo piano, volo). Deve restare sotto il ritmo più veloce
 * dell'estrazione automatica (5 s): i telefoni aspettano tanto prima di mostrare il numero, così
 * non lo svelano prima del proiettore. Va tenuta allineata a release() e fly().
 */
export const DRAW_FX_MS = SPIN_MS + DROP_MS + PAUSE_MS + REVEAL_MS + HOLD_MS + FLY_MS;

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
  private readonly appRef = inject(ApplicationRef);
  private readonly injector = inject(EnvironmentInjector);

  private abortDraw?: () => void;

  /** Interrompe l'estrazione in corso: `drawFromUrn` si risolve con `false`. */
  cancelDraw(): void {
    this.abortDraw?.();
  }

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
  drawFromUrn(n: number, drawn: readonly number[], target: HTMLElement | null): Promise<boolean> {
    let cancelled = false;
    let cleanUp = () => {};

    const aborted = new Promise<boolean>((resolve) => {
      this.abortDraw = () => {
        cancelled = true;
        cleanUp();
        resolve(false);
      };
    });

    return Promise.race([
      this.playDraw(n, drawn, target, () => cancelled, (dispose) => (cleanUp = dispose)),
      aborted,
    ]);
  }

  private async playDraw(
    n: number,
    drawn: readonly number[],
    target: HTMLElement | null,
    cancelled: () => boolean,
    onStart: (dispose: () => void) => void,
  ): Promise<boolean> {
    // Scheda nascosta: il browser ferma i fotogrammi e l'animazione non finirebbe.
    if (this.reducedMotion || !target || this.document.hidden) {
      return false;
    }

    const [Matter, gsap] = await Promise.all([
      import('matter-js').then((m) => (m as unknown as { default?: typeof import('matter-js') }).default ?? m).catch(() => null),
      this.gsap(),
    ]);

    if (!Matter || !gsap || cancelled()) {
      return false;
    }

    const layer = this.document.createElement('div');
    layer.className = 'fx-urn';
    layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML = `<canvas></canvas><p class="fx-urn-text">Si mescola…</p>`;
    this.document.body.appendChild(layer);
    const removeSnow = this.addSnow(layer);

    const canvas = layer.querySelector('canvas')!;
    const urn = new SnowGlobe(Matter, canvas, drawn);
    gsap.fromTo(layer, { opacity: 0 }, { opacity: 1, duration: 0.3 });
    // Il globo arriva dal basso e si assesta, invece di comparire già fermo.
    gsap.fromTo(canvas, { y: 90, scale: 0.8 }, { y: 0, scale: 1, duration: 0.6, ease: 'back.out(1.8)' });

    // Toglie urna e pallina in volo, anche a metà strada.
    const dispose = () => {
      urn.stop();
      removeSnow();
      layer.remove();
      this.document.querySelectorAll('.fx-fly, .fx-spark').forEach((ball) => ball.remove());
    };
    onStart(dispose);

    try {
      await urn.spin(SPIN_MS);
      if (cancelled()) return false;
      layer.querySelector('.fx-urn-text')!.textContent = 'Sta uscendo…';
      const exit = await urn.release(n);
      if (cancelled()) return false;
      layer.querySelector('.fx-urn-text')!.textContent = `È uscito il ${n}!`;
      layer.classList.add('done');
      await wait(HOLD_MS);
      if (cancelled()) return false;

      urn.hideExitBall();
      gsap.to(layer, { opacity: 0, duration: 0.35 });
      await this.fly(gsap, n, exit, target);
      return true;
    } finally {
      urn.stop();
      removeSnow();
      layer.remove();
    }
  }

  /** Neve che cade dietro all'urna; restituisce la funzione che la toglie. */
  private addSnow(layer: HTMLElement): () => void {
    const snow = createComponent(Snowfall, { environmentInjector: this.injector });
    snow.setInput('night', true);
    this.appRef.attachView(snow.hostView);
    layer.prepend(snow.location.nativeElement);

    let removed = false;
    return () => {
      if (!removed) {
        removed = true;
        snow.destroy();
      }
    };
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

    let tick = 0;

    return new Promise((resolve) => {
      gsap.set(ball, { x: dx, y: dy, scale: from.d / size });
      gsap
        .timeline({
          // Scia di scintille dietro la pallina.
          onUpdate: () => {
            // Se l'estrazione è stata interrotta la pallina non c'è più: niente scia.
            if (ball.isConnected && tick++ % 2 === 0) {
              const at = ball.getBoundingClientRect();
              this.spark(
                at.left + at.width * (0.2 + Math.random() * 0.6),
                at.top + at.height * (0.2 + Math.random() * 0.6),
              );
            }
          },
          onComplete: () => {
            // All'atterraggio le scintille si aprono a corona.
            for (let i = 0; ball.isConnected && i < 18; i++) {
              const angle = (i / 18) * Math.PI * 2;
              this.spark(
                rect.left + size / 2 + Math.cos(angle) * size * 0.5,
                rect.top + size / 2 + Math.sin(angle) * size * 0.5,
                Math.cos(angle) * size * 0.45,
                Math.sin(angle) * size * 0.45,
              );
            }
            ball.remove();
            resolve();
          },
        })
        .to(ball, { x: 0, duration: FLY_MS / 1000, ease: 'power1.inOut' }, 0)
        .to(ball, { y: Math.min(dy, 0) - size * 0.5, duration: (FLY_MS / 1000) * 0.45, ease: 'power2.out' }, 0)
        .to(ball, { y: 0, duration: (FLY_MS / 1000) * 0.55, ease: 'power2.in' }, (FLY_MS / 1000) * 0.45)
        .to(ball, { scale: 1, duration: FLY_MS / 1000, ease: 'power2.in' }, 0);
    });
  }

  /** Una stellina che si sposta di `dx`, `dy` e si spegne da sola. */
  private spark(x: number, y: number, dx = 0, dy = 24): void {
    const spark = this.document.createElement('i');
    spark.className = 'fx-spark';
    spark.style.cssText = `left:${x}px;top:${y}px;--dx:${dx}px;--dy:${dy}px`;
    spark.addEventListener('animationend', () => spark.remove());
    this.document.body.appendChild(spark);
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
