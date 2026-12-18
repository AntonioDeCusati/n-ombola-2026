type MatterLib = typeof import('matter-js');

/** Tempo che il numero estratto impiega a venire in primo piano. */
export const REVEAL_MS = 550;

const GOLD = '#e8a400';
const GOLD_DEEP = '#a86a00';
const GOLD_LIGHT = '#ffd166';

/** Come sul tabellone e sulla pallina dell'ultimo estratto: dispari fucsia, pari abete. */
const ODD = { color: '#ec008c', deep: '#b5006b' };
const EVEN = { color: '#1f8a4c', deep: '#17603a' };

const FLAKES = 90;

/** Velocità del vortice mentre si mescola, in radianti a ogni passo della fisica. */
const SWIRL = 0.085;

interface Flake {
  x: number;
  y: number;
  size: number;
  fall: number;
  phase: number;
}

/**
 * L'urna: una palla di neve con dentro le palline non ancora estratte. La
 * fisica gira solo mentre è a schermo; passo fisso, così va alla stessa
 * velocità a 60 e a 120 Hz.
 */
export class SnowGlobe {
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
  private readonly flakes: Flake[];
  /** Il numero di questa estrazione, scritto sulla targhetta. */
  private readonly turn: number;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private time = 0;
  private spinning = false;
  /** Il numero estratto in primo piano; `q` va da 0 (nel mucchio) a 1. */
  private reveal: { n: number; x: number; y: number; radius: number; q: number } | null = null;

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

    this.cx = this.w / 2;
    this.R = this.w * 0.44;
    this.cy = this.R + this.w * 0.03;
    // Abbastanza piccole da lasciare spazio per girare anche quando sono 90.
    this.r = this.R * 0.074;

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

    this.turn = drawn.length + 1;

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

    this.flakes = Array.from({ length: FLAKES }, () => ({
      x: this.cx + (Math.random() - 0.5) * this.R * 2,
      y: this.cy + (Math.random() - 0.5) * this.R * 2,
      size: this.w * (0.002 + Math.random() * 0.005),
      fall: this.w * (0.0006 + Math.random() * 0.0012),
      phase: Math.random() * Math.PI * 2,
    }));

    this.raf = requestAnimationFrame(this.frame);
  }

  spin(ms: number): Promise<void> {
    this.spinning = true;
    return new Promise((resolve) =>
      setTimeout(() => {
        this.spinning = false;
        resolve();
      }, ms),
    );
  }

  /** La pallina `n` viene in primo piano; restituisce dove si trova a schermo. */
  release(n: number): Promise<{ x: number; y: number; d: number }> {
    const body = this.balls.find((b) => Number(b.label) === n);
    const from = body ? { x: body.position.x, y: body.position.y } : { x: this.cx, y: this.cy };

    if (body) {
      this.M.Composite.remove(this.engine.world, body);
      this.balls = this.balls.filter((b) => b !== body);
    }

    const ball = (this.reveal = { n, ...from, radius: this.r, q: 0 });
    const target = this.R * 0.52;
    const start = performance.now();

    return new Promise((resolve) => {
      const step = (t: number) => {
        const q = Math.min(1, Math.max(0, (t - start) / REVEAL_MS));
        // Arriva superando di poco la misura, poi si assesta.
        const back = 1 + 2.4 * Math.pow(q - 1, 3) + 1.4 * Math.pow(q - 1, 2);
        const ease = 1 - Math.pow(1 - q, 3);

        ball.x = from.x + (this.cx - from.x) * ease;
        ball.y = from.y + (this.cy - from.y) * ease;
        ball.radius = this.r + (target - this.r) * back;
        ball.q = ease;

        if (q < 1) {
          requestAnimationFrame(step);
          return;
        }

        const rect = this.canvas.getBoundingClientRect();
        resolve({ x: rect.left + ball.x, y: rect.top + ball.y, d: ball.radius * 2 });
      };
      requestAnimationFrame(step);
    });
  }

  hideExitBall(): void {
    this.reveal = null;
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
  }

  private readonly frame = (t: number) => {
    this.acc += Math.min(50, t - (this.last || t));
    this.last = t;
    this.time = t;

    while (this.acc >= 1000 / 60) {
      this.step();
      this.acc -= 1000 / 60;
    }

    this.paint();
    this.raf = requestAnimationFrame(this.frame);
  };

  /** Palline e neve girano in vortice mentre l'urna si mescola, poi ricadono. */
  private step(): void {
    const { Body, Vector, Engine } = this.M;

    if (this.spinning) {
      const jitter = this.R * 0.03;

      for (const b of this.balls) {
        // Si tira la velocità verso il vortice; il caso le rimescola tra loro.
        const swirled = {
          x: b.velocity.x * 0.84 - (b.position.y - this.cy) * SWIRL * 0.16,
          y: b.velocity.y * 0.84 + (b.position.x - this.cx) * SWIRL * 0.16,
        };
        const next = Vector.add(swirled, {
          x: (Math.random() - 0.5) * jitter,
          y: (Math.random() - 0.5) * jitter,
        });
        const speed = Vector.magnitude(next);

        // Oltre questa velocità una pallina può attraversare il vetro.
        Body.setVelocity(b, speed > 18 ? Vector.mult(next, 18 / speed) : next);
        Body.setAngularVelocity(b, SWIRL * 1.6);
      }
    }

    Engine.update(this.engine, 1000 / 60);

    for (const f of this.flakes) {
      f.phase += 0.03;
      f.x += Math.sin(f.phase) * this.w * 0.0008;
      f.y += f.fall;

      if (this.spinning) {
        // Vortice attorno al centro del globo.
        const dx = f.x - this.cx;
        const dy = f.y - this.cy;
        f.x -= dy * 0.06;
        f.y += dx * 0.06;
      }

      if (Math.hypot(f.x - this.cx, f.y - this.cy) > this.R) {
        f.x = this.cx + (Math.random() - 0.5) * this.R * 1.4;
        f.y = this.cy - this.R * (0.4 + Math.random() * 0.4);
      }
    }
  }

  private paint(): void {
    const { ctx: x, cx, cy, R, w, h } = this;

    x.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    x.clearRect(0, 0, w, h);

    x.save();
    // Scossa del globo sulla base mentre si mescola.
    if (this.spinning) {
      x.translate(cx, cy + R);
      x.rotate(Math.sin(this.time / 60) * 0.018);
      x.translate(-cx, -cy - R);
    }
    this.paintGlobe();
    x.restore();

    this.paintBase();
  }

  private paintGlobe(): void {
    const { ctx: x, cx, cy, R, r } = this;
    const circle = () => {
      x.beginPath();
      x.arc(cx, cy, R, 0, Math.PI * 2);
    };

    x.save();
    circle();
    x.clip();

    // Cielo dentro il vetro e cumulo di neve sul fondo
    const sky = x.createRadialGradient(cx, cy - R * 0.35, R * 0.1, cx, cy, R);
    sky.addColorStop(0, '#3d5c8f');
    sky.addColorStop(0.65, '#22345c');
    sky.addColorStop(1, '#14213f');
    x.fillStyle = sky;
    x.fillRect(cx - R, cy - R, R * 2, R * 2);

    x.fillStyle = '#eef4fc';
    x.beginPath();
    x.moveTo(cx - R, cy + R * 0.62);
    x.quadraticCurveTo(cx - R * 0.45, cy + R * 0.42, cx, cy + R * 0.64);
    x.quadraticCurveTo(cx + R * 0.5, cy + R * 0.82, cx + R, cy + R * 0.55);
    x.lineTo(cx + R, cy + R);
    x.lineTo(cx - R, cy + R);
    x.fill();

    for (const b of this.balls) {
      const sprite = this.sprite(Number(b.label));
      const size = sprite.width / this.dpr;
      x.save();
      x.translate(b.position.x, b.position.y);
      x.rotate(b.angle);
      x.drawImage(sprite, -size / 2, -size / 2, size, size);
      x.restore();
    }

    x.fillStyle = 'rgba(255,255,255,.85)';
    for (const f of this.flakes) {
      x.beginPath();
      x.arc(f.x, f.y, f.size, 0, Math.PI * 2);
      x.fill();
    }

    const out = this.reveal;
    if (out) {
      // Il resto si scurisce e restano i raggi dietro al numero.
      x.fillStyle = `rgba(11,17,36,${0.68 * out.q})`;
      x.fillRect(cx - R, cy - R, R * 2, R * 2);

      x.fillStyle = `rgba(255,209,102,${0.28 * out.q})`;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + this.time / 1400;
        x.beginPath();
        x.moveTo(out.x, out.y);
        x.arc(out.x, out.y, R * 1.6, a, a + Math.PI / 16);
        x.fill();
      }
    }

    x.restore();

    // Vetro: bordo sottile e due riflessi
    circle();
    x.lineWidth = R * 0.028;
    x.strokeStyle = 'rgba(207,232,255,.75)';
    x.stroke();

    x.lineCap = 'round';
    x.strokeStyle = 'rgba(255,255,255,.45)';
    x.lineWidth = R * 0.05;
    x.beginPath();
    x.arc(cx, cy, R * 0.88, Math.PI * 1.08, Math.PI * 1.4);
    x.stroke();
    x.lineWidth = R * 0.028;
    x.beginPath();
    x.arc(cx, cy, R * 0.9, Math.PI * 0.12, Math.PI * 0.24);
    x.stroke();

    // Il numero estratto sta davanti al vetro.
    if (out) {
      this.paintBauble(x, out.x, out.y, Math.max(r, out.radius), out.n);
    }
  }

  /** Piedistallo fucsia con fasce d'oro e la targhetta dell'estrazione. */
  private paintBase(): void {
    const { ctx: x, cx, cy, R, w, h } = this;
    const top = cy + R * 0.95;
    const bottom = h - w * 0.02;
    const halfTop = R * 0.68;
    const halfBottom = R * 0.9;

    const body = x.createLinearGradient(cx - halfBottom, 0, cx + halfBottom, 0);
    body.addColorStop(0, '#7d004a');
    body.addColorStop(0.45, '#ec008c');
    body.addColorStop(1, '#8f0055');
    x.fillStyle = body;
    x.beginPath();
    x.moveTo(cx - halfTop, top);
    x.quadraticCurveTo(cx, top + R * 0.16, cx + halfTop, top);
    x.lineTo(cx + halfBottom, bottom);
    x.lineTo(cx - halfBottom, bottom);
    x.fill();

    const gold = x.createLinearGradient(cx - halfBottom, 0, cx + halfBottom, 0);
    gold.addColorStop(0, GOLD_DEEP);
    gold.addColorStop(0.42, GOLD_LIGHT);
    gold.addColorStop(1, GOLD_DEEP);
    x.strokeStyle = gold;
    x.lineCap = 'round';

    x.lineWidth = w * 0.028;
    x.beginPath();
    x.moveTo(cx - halfTop, top);
    x.quadraticCurveTo(cx, top + R * 0.16, cx + halfTop, top);
    x.stroke();
    x.lineWidth = w * 0.022;
    x.beginPath();
    x.moveTo(cx - halfBottom, bottom);
    x.lineTo(cx + halfBottom, bottom);
    x.stroke();

    const plateW = R * 0.95;
    const plateH = w * 0.085;
    const plateY = (top + R * 0.08 + bottom) / 2;
    x.fillStyle = gold;
    x.beginPath();
    x.roundRect(cx - plateW / 2, plateY - plateH / 2, plateW, plateH, plateH / 2);
    x.fill();

    x.fillStyle = '#4a2f00';
    x.font = `700 ${plateH * 0.56}px 'Fredoka Variable', 'Segoe UI', sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(`Estrazione n. ${this.turn}`, cx, plateY + plateH * 0.04);
  }

  /** Un addobbo con attacco dorato, uguale dentro il globo e in primo piano. */
  private paintBauble(
    x: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    n: number,
  ): void {
    const { color, deep } = n % 2 === 0 ? EVEN : ODD;

    x.fillStyle = GOLD;
    x.beginPath();
    x.roundRect(cx - radius * 0.24, cy - radius * 1.17, radius * 0.48, radius * 0.26, radius * 0.07);
    x.fill();

    const body = x.createRadialGradient(cx, cy - radius * 0.1, radius * 0.45, cx, cy, radius);
    body.addColorStop(0, color);
    body.addColorStop(1, deep);
    x.fillStyle = body;
    x.beginPath();
    x.arc(cx, cy, radius, 0, Math.PI * 2);
    x.fill();

    const shine = x.createRadialGradient(
      cx - radius * 0.38,
      cy - radius * 0.44,
      0,
      cx - radius * 0.38,
      cy - radius * 0.44,
      radius * 0.55,
    );
    shine.addColorStop(0, 'rgba(255,255,255,.65)');
    shine.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = shine;
    x.fill();

    x.fillStyle = '#fff';
    x.font = `700 ${radius * 0.95}px 'Fredoka Variable', 'Segoe UI', sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(String(n), cx, cy + radius * 0.06);
  }

  /** Ogni pallina si disegna una volta sola e poi si riusa. */
  private sprite(n: number): HTMLCanvasElement {
    const cached = this.sprites.get(n);
    if (cached) return cached;

    const radius = this.r * this.dpr;
    const c = document.createElement('canvas');
    // Margine per l'attacco, che sporge sopra la pallina.
    c.width = c.height = Math.ceil(radius * 2.6);
    this.paintBauble(c.getContext('2d')!, c.width / 2, c.height / 2, radius, n);

    this.sprites.set(n, c);
    return c;
  }
}
