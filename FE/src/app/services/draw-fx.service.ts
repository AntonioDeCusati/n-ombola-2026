import { DOCUMENT, Injectable, inject } from '@angular/core';

/** Colori delle palline nell'urna, per decina. */
const BALL_COLORS = ['#ec008c', '#e8a400', '#1f8a4c', '#2f7fd1', '#8b3fd1'];

/** Durata del mescolamento prima che la pallina esca. */
const SPIN_MS = 1600;

/** Pausa con la pallina ferma all'uscita, prima del volo. */
const HOLD_MS = 500;

/**
 * Durata dell'estrazione dall'urna sul Banco (mescolamento, uscita 550 ms, pausa,
 * volo 900 ms): i telefoni aspettano tanto prima di mostrare il numero, così
 * non lo svelano prima del proiettore. Va tenuta allineata a release() e fly().
 */
export const DRAW_FX_MS = SPIN_MS + 550 + HOLD_MS + 900;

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
    layer.innerHTML = `<span class="fx-urn-label">ESTRAZIONE N° ${drawn.length + 1}</span><canvas></canvas><p class="fx-urn-text">Si mescola…</p>`;
    this.document.body.appendChild(layer);

    const canvas = layer.querySelector('canvas')!;
    const urn = new Urn(Matter, canvas, drawn);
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
      gsap.set(ball, { x: dx, y: dy, scale: from.d / size, rotation: -300 });
      gsap
        .timeline({
          onComplete: () => {
            ball.remove();
            resolve();
          },
        })
        .to(ball, { x: 0, rotation: 0, duration: 0.9, ease: 'power1.inOut' }, 0)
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
type MatterLib = typeof import('matter-js');

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Tamburo di vetro con le palline non ancora estratte. La fisica gira solo
 * mentre l'urna è a schermo; passo fisso, così va alla stessa velocità
 * a 60 e a 120 Hz.
 */
class Urn {
  private readonly engine: import('matter-js').Engine;
  private balls: import('matter-js').Body[];
  private readonly ctx: CanvasRenderingContext2D;
  private readonly w: number;
  private readonly h: number;
  private readonly dpr: number;
  private readonly cx: number;
  private readonly cy: number;
  private readonly R: number;
  private readonly r: number;
  private readonly sprites = new Map<number, HTMLCanvasElement>();
  private raf = 0;
  private last = 0;
  private acc = 0;
  private spinning = false;
  private exitBall: { n: number; x: number; y: number; k: number } | null = null;

  constructor(
    private readonly M: MatterLib,
    private readonly canvas: HTMLCanvasElement,
    drawn: readonly number[],
  ) {
    this.w = canvas.clientWidth;
    this.h = canvas.clientHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = this.w * this.dpr;
    canvas.height = this.h * this.dpr;
    this.ctx = canvas.getContext('2d')!;

    this.cx = this.cy = this.w / 2;
    this.R = this.w / 2 - this.w * 0.04;
    this.r = this.R * 0.083;

    this.engine = M.Engine.create();

    const segments = 36;
    const thick = this.w * 0.08;
    const walls = Array.from({ length: segments }, (_, i) => {
      const a = (i / segments) * Math.PI * 2;
      return M.Bodies.rectangle(
        this.cx + Math.cos(a) * (this.R + thick / 2),
        this.cy + Math.sin(a) * (this.R + thick / 2),
        thick,
        ((2 * Math.PI * (this.R + thick)) / segments) * 1.15,
        { isStatic: true, angle: a },
      );
    });

    const taken = new Set(drawn);
    this.balls = [];
    for (let n = 1; n <= 90; n++) {
      if (taken.has(n)) continue;
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * (this.R - this.r * 1.5);
      this.balls.push(
        M.Bodies.circle(this.cx + Math.cos(a) * d, this.cy + Math.sin(a) * d, this.r, {
          restitution: 0.55,
          friction: 0.02,
          frictionAir: 0.012,
          label: String(n),
        }),
      );
    }

    M.Composite.add(this.engine.world, [...walls, ...this.balls]);

    // Si assestano sul fondo prima di comparire.
    for (let i = 0; i < 90; i++) M.Engine.update(this.engine, 1000 / 60);

    this.raf = requestAnimationFrame(this.frame);
  }

  spin(ms: number): Promise<void> {
    this.spinning = true;
    return wait(ms).then(() => {
      this.spinning = false;
    });
  }

  /** La pallina `n` esce dalla bocca in basso; restituisce dove si trova a schermo. */
  release(n: number): Promise<{ x: number; y: number; d: number }> {
    const body = this.balls.find((b) => Number(b.label) === n);
    const from = body ? { x: body.position.x, y: body.position.y } : { x: this.cx, y: this.cy };

    if (body) {
      this.M.Composite.remove(this.engine.world, body);
      this.balls = this.balls.filter((b) => b !== body);
    }

    const ball = (this.exitBall = { n, ...from, k: 1 });
    const to = { x: this.cx, y: this.h - this.r * 2.3 };
    const start = performance.now();

    return new Promise((resolve) => {
      const step = (t: number) => {
        const q = Math.min(1, (t - start) / 550);
        const e = 1 - Math.pow(1 - q, 3);
        ball.x = from.x + (to.x - from.x) * e;
        ball.y = from.y + (to.y - from.y) * e;
        ball.k = 1 + e * 1.2;

        if (q < 1) {
          requestAnimationFrame(step);
          return;
        }

        const rect = this.canvas.getBoundingClientRect();
        resolve({ x: rect.left + ball.x, y: rect.top + ball.y, d: this.r * 2 * ball.k });
      };
      requestAnimationFrame(step);
    });
  }

  hideExitBall(): void {
    this.exitBall = null;
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
  }

  private readonly frame = (t: number) => {
    this.acc += Math.min(50, t - (this.last || t));
    this.last = t;

    while (this.acc >= 1000 / 60) {
      this.step();
      this.acc -= 1000 / 60;
    }

    this.paint();
    this.raf = requestAnimationFrame(this.frame);
  };

  /** Getti d'aria dal basso mentre l'urna gira. */
  private step(): void {
    const { Body, Vector, Engine } = this.M;

    if (this.spinning) {
      for (const b of this.balls) {
        if (b.position.y > this.cy - this.R * 0.2) {
          Body.applyForce(b, b.position, {
            x: (Math.random() - 0.5) * b.mass * 0.004,
            y: -Math.random() * b.mass * 0.0055,
          });
        }
        if (Vector.magnitude(b.velocity) > 18) {
          Body.setVelocity(b, Vector.mult(Vector.normalise(b.velocity), 18));
        }
      }
    }

    Engine.update(this.engine, 1000 / 60);
  }

  private paint(): void {
    const { ctx: x, cx, cy, R, r, w, h } = this;

    x.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    x.clearRect(0, 0, w, h);

    // Bocca d'uscita
    x.fillStyle = '#26365a';
    x.fillRect(cx - r * 2.6, cy + R * 0.8, r * 5.2, h - cy - R * 0.8);

    // Vetro
    const glass = x.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R);
    glass.addColorStop(0, 'rgba(143,211,255,.2)');
    glass.addColorStop(1, 'rgba(23,33,58,.92)');
    x.beginPath();
    x.arc(cx, cy, R, 0, Math.PI * 2);
    x.fillStyle = glass;
    x.fill();

    for (const b of this.balls) {
      x.save();
      x.translate(b.position.x, b.position.y);
      x.rotate(b.angle);
      x.drawImage(this.sprite(Number(b.label)), -r, -r, r * 2, r * 2);
      x.restore();
    }

    // Cerchio dorato e riflesso
    x.beginPath();
    x.arc(cx, cy, R, 0, Math.PI * 2);
    x.lineWidth = w * 0.022;
    x.strokeStyle = '#e8a400';
    x.stroke();
    x.beginPath();
    x.arc(cx, cy, R * 0.86, Math.PI * 1.1, Math.PI * 1.45);
    x.lineWidth = w * 0.018;
    x.lineCap = 'round';
    x.strokeStyle = 'rgba(255,255,255,.22)';
    x.stroke();

    const out = this.exitBall;
    if (out) {
      const d = r * 2 * out.k;
      x.drawImage(this.sprite(out.n), out.x - d / 2, out.y - d / 2, d, d);
    }
  }

  /** Ogni pallina si disegna una volta sola e poi si riusa. */
  private sprite(n: number): HTMLCanvasElement {
    const cached = this.sprites.get(n);
    if (cached) return cached;

    // Più grande del necessario: resta nitida anche quando esce ingrandita.
    const rr = this.r * this.dpr * 2.2;
    const size = Math.ceil(rr * 2);
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d')!;
    const m = size / 2;

    x.beginPath();
    x.arc(m, m, rr, 0, Math.PI * 2);
    x.fillStyle = BALL_COLORS[Math.floor(n / 10) % BALL_COLORS.length];
    x.fill();

    const shine = x.createRadialGradient(m - rr * 0.35, m - rr * 0.4, 0, m, m, rr);
    shine.addColorStop(0, 'rgba(255,255,255,.75)');
    shine.addColorStop(0.45, 'rgba(255,255,255,0)');
    shine.addColorStop(1, 'rgba(0,0,0,.35)');
    x.fillStyle = shine;
    x.fill();

    x.beginPath();
    x.arc(m, m, rr * 0.56, 0, Math.PI * 2);
    x.fillStyle = '#fff';
    x.fill();

    x.fillStyle = '#172033';
    x.font = `700 ${rr * 0.62}px 'Fredoka Variable', 'Segoe UI', sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(String(n), m, m + rr * 0.04);

    this.sprites.set(n, c);
    return c;
  }
}
