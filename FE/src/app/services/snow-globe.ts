type MatterLib = typeof import('matter-js');

/** La pallina estratta scende sullo scivolo, si ferma, poi si ingrandisce dov'è arrivata. */
export const DROP_MS = 950;
export const PAUSE_MS = 180;
export const REVEAL_MS = 700;

const GOLD = '#e8a400';
const GOLD_DEEP = '#a86a00';
const GOLD_LIGHT = '#ffd166';

/** Come sul tabellone e sulla pallina dell'ultimo estratto: dispari fucsia, pari abete. */
const ODD = { color: '#ec008c', deep: '#b5006b' };
const EVEN = { color: '#1f8a4c', deep: '#17603a' };

const FLAKES = 90;

/** Dove comincia lo scivolo: sul fianco destro, poco sopra il mucchio delle palline ferme. */
const MOUTH_ANGLE = -0.16;

interface Point {
  x: number;
  y: number;
}

/** Velocità del vortice mentre si mescola, in radianti a ogni passo della fisica. */
const SWIRL = 0.072;
/** Il vortice parte e si spegne gradualmente. */
const STIR_IN_MS = 350;
const STIR_OUT_MS = 450;

/** Durata di un passo della fisica. */
const STEP_MS = 1000 / 60;

/** Da 0 a 1 partendo e arrivando piano. */
const smooth = (k: number) => {
  const q = Math.min(1, Math.max(0, k));
  return q * q * (3 - 2 * q);
};
const mix = (start: number, end: number, k: number) => start + (end - start) * k;

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  /** Da 1 a 0: quando si spegne sparisce. */
  life: number;
  color: string;
}

interface Flake {
  x: number;
  y: number;
  size: number;
  fall: number;
  phase: number;
  /** Posizione al passo precedente, per disegnare a metà strada. */
  px: number;
  py: number;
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
  /** Misura di riferimento per spessori e particelle, proporzionata al globo. */
  private readonly unit: number;
  /** Dove la pallina imbocca lo scivolo e dove si ferma. */
  private readonly mouth: Point;
  private readonly cup: Point;
  private readonly sprites = new Map<number, HTMLCanvasElement>();
  private readonly flakes: Flake[];
  /** Il numero di questa estrazione, scritto sulla targhetta. */
  private readonly turn: number;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private time = 0;
  private spinStart = 0;
  private spinMs = 0;
  /** Quanto si sta mescolando, da 0 a 1. */
  private stir = 0;
  /** Frazione di passo trascorsa al momento di disegnare. */
  private blend = 0;
  /** Palline al passo precedente, e il passo proprio di ognuna nel vortice. */
  private readonly before = new Map<import('matter-js').Body, { x: number; y: number; angle: number }>();
  private readonly pace = new Map<import('matter-js').Body, number>();
  private tween: { start: number; ms: number; draw: (q: number) => void; done: () => void } | null = null;
  private revealedAt = 0;
  /** Il globo oscilla come appoggiato su una molla: segue il mescolamento e si assesta. */
  private tilt = 0;
  private tiltSpeed = 0;
  /** Deformazione elastica della pallina estratta: positiva schiacciata, negativa allungata. */
  private jelly = 0;
  private jellySpeed = 0;
  private sparks: Spark[] = [];
  /** Il numero estratto in primo piano; `q` va da 0 (nel mucchio) a 1. */
  private reveal: { n: number; x: number; y: number; radius: number; q: number; angle: number } | null = null;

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

    // Il globo sta a sinistra; a destra c'è lo spazio per il numero estratto.
    this.R = this.h * 0.38;
    this.unit = this.R / 0.44;
    this.cx = this.R + this.unit * 0.03;
    this.cy = this.R + this.unit * 0.03;
    // Abbastanza piccole da lasciare spazio per girare anche quando sono 90.
    this.r = this.R * 0.074;
    this.mouth = {
      x: this.cx + Math.cos(MOUTH_ANGLE) * this.R,
      y: this.cy + Math.sin(MOUTH_ANGLE) * this.R,
    };
    this.cup = { x: this.cx + this.R + (this.w - this.cx - this.R) * 0.58, y: this.h * 0.78 };

    this.engine = M.Engine.create();

    const segments = 36;
    const thick = this.unit * 0.08;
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

    for (const ball of this.balls) {
      this.pace.set(ball, 0.7 + Math.random() * 0.6);
    }

    this.flakes = Array.from({ length: FLAKES }, () => ({
      x: this.cx + (Math.random() - 0.5) * this.R * 2,
      y: this.cy + (Math.random() - 0.5) * this.R * 2,
      px: this.cx,
      py: this.cy,
      size: this.unit * (0.002 + Math.random() * 0.005),
      fall: this.unit * (0.0006 + Math.random() * 0.0012),
      phase: Math.random() * Math.PI * 2,
    }));

    this.raf = requestAnimationFrame(this.frame);
  }

  spin(ms: number): Promise<void> {
    this.spinStart = performance.now();
    this.spinMs = ms;
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * La pallina `n` lascia il mucchio, rotola giù per lo scivolo e si ingrandisce;
   * restituisce dove si trova a schermo.
   */
  async release(n: number): Promise<{ x: number; y: number; d: number }> {
    const body = this.balls.find((b) => Number(b.label) === n);
    const from = body ? { x: body.position.x, y: body.position.y } : { x: this.cx, y: this.cy };

    if (body) {
      this.M.Composite.remove(this.engine.world, body);
      this.balls = this.balls.filter((b) => b !== body);
    }

    const ball = (this.reveal = { n, ...from, radius: this.r, q: 0, angle: 0 });
    let landed = false;
    let burst = false;
    const onSlide = this.r * 1.6;

    // Un saltello dal mucchio fino all'imbocco, poi rotola giù per lo scivolo.
    // Giri interi, così in fondo il numero è di nuovo dritto.
    const turns = Math.PI * 2 * 3;

    await this.animate(DROP_MS, (q) => {
      if (q < 0.32) {
        const k = smooth(q / 0.32);
        ball.x = mix(from.x, this.mouth.x, k);
        ball.y = mix(from.y, this.mouth.y, k) - Math.sin(k * Math.PI) * this.R * 0.14;
        ball.radius = mix(this.r, onSlide, k);
        return;
      }

      const p = (q - 0.32) / 0.68;
      // In fondo risale di poco e torna, come una pallina che si ferma.
      const settle = p > 0.82 ? Math.sin(((p - 0.82) / 0.18) * Math.PI) * 0.045 : 0;
      const t = p < 0.82 ? smooth(Math.pow(p / 0.82, 1.25)) : 1 - settle;
      const at = this.slidePoint(t);

      ball.x = at.x;
      ball.y = at.y;
      ball.radius = onSlide;
      ball.angle = turns * t;

      // Arrivata in fondo: un piccolo colpo, il globo lo sente e si alza un po' di neve.
      if (!landed && p >= 0.82) {
        landed = true;
        this.jellySpeed += 0.07;
        this.tiltSpeed += 0.005;
        this.burst(this.cup.x, this.cup.y + onSlide, 14, this.unit * 0.007, '#ffffff');
      }
    });
    ball.angle = 0;

    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));

    // Cresce dov'è uscita, con il fondo che resta appoggiato al piattino.
    const target = this.R * 0.52;
    const end = this.cup.y + onSlide - target;
    await this.animate(REVEAL_MS, (q) => {
      const ease = smooth(q);
      // Supera di poco la misura sul finale, poi si assesta.
      const overshoot = q > 0.6 ? Math.sin(((q - 0.6) / 0.4) * Math.PI) * target * 0.06 : 0;

      ball.y = mix(this.cup.y, end, ease);
      ball.radius = mix(onSlide, target, ease) + overshoot;
      ball.q = ease;

      if (!burst && q >= 0.6) {
        burst = true;
        this.jellySpeed += 0.07;
        this.burst(this.cup.x, end, 56, this.unit * 0.022, GOLD_LIGHT, target * 0.85);
      }
    });
    this.revealedAt = performance.now();

    const rect = this.canvas.getBoundingClientRect();
    return { x: rect.left + ball.x, y: rect.top + ball.y, d: ball.radius * 2 };
  }

  /** Avanza `draw` da 0 a 1 in `ms`, dentro lo stesso fotogramma che ridisegna il globo. */
  private animate(ms: number, draw: (q: number) => void): Promise<void> {
    return new Promise((done) => {
      this.tween = { start: performance.now(), ms, draw, done };
    });
  }

  /** Il percorso della pallina, da 0 (imbocco) a 1 (piattino): quasi piano, giù, e di nuovo piano. */
  private slidePoint(t: number): Point {
    const { mouth, cup } = this;
    const middle = mouth.x + (cup.x - mouth.x) * 0.46;
    const bend = [mouth, { x: middle, y: mouth.y + (cup.y - mouth.y) * 0.06 }, { x: middle, y: cup.y }, cup];
    const u = 1 - t;
    const weights = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];

    return {
      x: bend.reduce((sum, point, i) => sum + point.x * weights[i], 0),
      y: bend.reduce((sum, point, i) => sum + point.y * weights[i], 0),
    };
  }

  /** Scintille che partono in tutte le direzioni, a distanza `from` da un punto. */
  private burst(x: number, y: number, count: number, speed: number, color: string, from = 0): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const push = speed * (0.35 + Math.random() * 0.65);

      this.sparks.push({
        x: x + Math.cos(angle) * from,
        y: y + Math.sin(angle) * from,
        vx: Math.cos(angle) * push,
        vy: Math.sin(angle) * push,
        size: this.unit * (0.008 + Math.random() * 0.016),
        life: 1,
        color: Math.random() < 0.3 ? '#ffffff' : color,
      });
    }
  }

  /** Molle del globo e della pallina estratta, e scintille. */
  private stepEffects(): void {
    const sway = this.stir * Math.sin(performance.now() / 95) * 0.024;
    this.tiltSpeed = (this.tiltSpeed + (sway - this.tilt) * 0.14) * 0.88;
    this.tilt += this.tiltSpeed;

    this.jellySpeed = (this.jellySpeed - this.jelly * 0.2) * 0.8;
    this.jelly += this.jellySpeed;

    for (const spark of this.sparks) {
      spark.vx *= 0.93;
      spark.vy = spark.vy * 0.93 + this.unit * 0.00045;
      spark.x += spark.vx;
      spark.y += spark.vy;
      spark.life -= 0.022;
    }
    this.sparks = this.sparks.filter((spark) => spark.life > 0);
  }

  /** Stelline a quattro punte. Passano dietro alla pallina, così il numero resta libero. */
  private paintSparks(): void {
    const x = this.ctx;

    for (const { x: px, y: py, size, life, color } of this.sparks) {
      const s = size * (0.4 + life * 0.6);
      x.globalAlpha = life;
      x.fillStyle = color;
      x.beginPath();
      x.moveTo(px, py - s);
      x.quadraticCurveTo(px, py, px + s, py);
      x.quadraticCurveTo(px, py, px, py + s);
      x.quadraticCurveTo(px, py, px - s, py);
      x.quadraticCurveTo(px, py, px, py - s);
      x.fill();
    }
    x.globalAlpha = 1;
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

    while (this.acc >= STEP_MS) {
      this.step();
      this.acc -= STEP_MS;
    }
    this.blend = this.acc / STEP_MS;

    const tween = this.tween;
    if (tween) {
      const q = Math.min(1, Math.max(0, (t - tween.start) / tween.ms));
      tween.draw(q);

      if (q === 1) {
        this.tween = null;
        tween.done();
      }
    }

    this.paint();
    this.raf = requestAnimationFrame(this.frame);
  };

  /** Palline e neve girano in vortice mentre l'urna si mescola, poi ricadono. */
  private step(): void {
    const { Body, Vector, Engine } = this.M;
    const elapsed = performance.now() - this.spinStart;
    this.stir = smooth(elapsed / STIR_IN_MS) * smooth((this.spinMs - elapsed) / STIR_OUT_MS);

    for (const b of this.balls) {
      this.before.set(b, { x: b.position.x, y: b.position.y, angle: b.angle });
    }

    if (this.stir > 0) {
      const pull = 0.16 * this.stir;
      const jitter = this.R * 0.03 * this.stir;

      for (const b of this.balls) {
        // Si tira la velocità verso il vortice; il caso le rimescola tra loro.
        const turn = SWIRL * (this.pace.get(b) ?? 1);
        const next = {
          x: b.velocity.x * (1 - pull) - (b.position.y - this.cy) * turn * pull + (Math.random() - 0.5) * jitter,
          y: b.velocity.y * (1 - pull) + (b.position.x - this.cx) * turn * pull + (Math.random() - 0.5) * jitter,
        };
        const speed = Vector.magnitude(next);

        // Oltre questa velocità una pallina può attraversare il vetro.
        Body.setVelocity(b, speed > 18 ? Vector.mult(next, 18 / speed) : next);
        Body.setAngularVelocity(b, b.angularVelocity * (1 - pull) + turn * 1.8 * pull);
      }
    }

    // Davanti all'imbocco non si fermano palline.
    for (const b of this.balls) {
      const dx = b.position.x - this.mouth.x;
      const dy = b.position.y - this.mouth.y;
      const distance = Math.hypot(dx, dy);

      if (distance > 0 && distance < this.r * 4) {
        Body.setVelocity(b, {
          x: b.velocity.x + (dx / distance) * 0.9,
          y: b.velocity.y + (dy / distance) * 0.9,
        });
      }
    }

    Engine.update(this.engine, STEP_MS);
    this.stepEffects();

    for (const f of this.flakes) {
      f.px = f.x;
      f.py = f.y;
      f.phase += 0.03;
      f.x += Math.sin(f.phase) * this.unit * 0.0008;
      f.y += f.fall;

      // Vortice attorno al centro del globo.
      const dx = f.x - this.cx;
      const dy = f.y - this.cy;
      f.x -= dy * 0.06 * this.stir;
      f.y += dx * 0.06 * this.stir;

      if (Math.hypot(f.x - this.cx, f.y - this.cy) > this.R) {
        f.x = f.px = this.cx + (Math.random() - 0.5) * this.R * 1.4;
        f.y = f.py = this.cy - this.R * (0.4 + Math.random() * 0.4);
      }
    }
  }

  private paint(): void {
    const { ctx: x, cx, cy, R, w, h } = this;

    x.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    x.clearRect(0, 0, w, h);

    x.save();
    x.translate(cx, cy + R);
    x.rotate(this.tilt);
    x.translate(-cx, -cy - R);
    this.paintGlobe();
    x.restore();

    this.paintBase();
    this.paintCup();
    this.paintSlide();
    this.paintRays();
    this.paintSparks();

    // Il numero estratto sta davanti a tutto.
    const out = this.reveal;
    if (out) {
      // Mentre lo si legge, il numero respira appena.
      const breath = out.q === 1 ? Math.sin((this.time - this.revealedAt) / 140) * 0.02 : 0;
      x.save();
      x.translate(out.x, out.y);
      x.scale(1 + this.jelly, 1 - this.jelly);
      x.rotate(out.angle);
      this.paintBauble(x, 0, 0, Math.max(this.r, out.radius) * (1 + breath), out.n);
      x.restore();
    }
  }

  /** Raggi dorati che sfumano dietro al numero estratto. */
  private paintRays(): void {
    const out = this.reveal;
    if (!out || out.q === 0) return;

    const x = this.ctx;
    const length = this.R * 0.95;
    const glow = x.createRadialGradient(out.x, out.y, 0, out.x, out.y, length);
    glow.addColorStop(0.4, `rgba(255,209,102,${0.5 * out.q})`);
    glow.addColorStop(1, 'rgba(255,209,102,0)');
    x.fillStyle = glow;

    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + this.time / 1400;
      x.beginPath();
      x.moveTo(out.x, out.y);
      x.arc(out.x, out.y, length, a, a + Math.PI / 16);
      x.fill();
    }
  }

  /**
   * Traccia un bordo dello scivolo: il percorso della pallina spostato di
   * `depth` verso il basso, perpendicolarmente alla discesa.
   */
  private traceSlide(depth: number): void {
    const x = this.ctx;
    x.beginPath();

    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const at = this.slidePoint(t);
      const before = this.slidePoint(Math.max(0, t - 0.02));
      const after = this.slidePoint(Math.min(1, t + 0.02));
      const slope = Math.atan2(after.y - before.y, after.x - before.x);

      x.lineTo(at.x - Math.sin(slope) * depth, at.y + Math.cos(slope) * depth);
    }

    x.lineTo(this.cup.x + this.r * 1.8, this.cup.y + depth);
  }

  /** Scivolo a strisce come un bastoncino di zucchero, con il bordo d'oro. */
  private paintSlide(): void {
    const { ctx: x, R, h, unit, mouth } = this;
    const ball = this.r * 1.6;
    const thick = this.r * 1.7;

    // Il sostegno a metà discesa.
    const middle = this.slidePoint(0.5);
    x.lineCap = 'round';
    x.lineWidth = unit * 0.022;
    x.strokeStyle = GOLD_DEEP;
    x.beginPath();
    x.moveTo(middle.x, middle.y + ball + thick);
    x.lineTo(middle.x, h - unit * 0.02);
    x.stroke();

    x.lineCap = 'butt';
    x.lineJoin = 'round';
    this.traceSlide(ball + thick / 2);
    x.lineWidth = thick;
    x.strokeStyle = '#ec008c';
    x.stroke();
    x.setLineDash([thick * 0.7, thick * 0.9]);
    x.strokeStyle = 'rgba(255,255,255,.9)';
    x.stroke();
    x.setLineDash([]);

    // Bordo su cui rotola la pallina e bordo inferiore.
    x.lineCap = 'round';
    x.lineWidth = R * 0.03;
    x.strokeStyle = GOLD_LIGHT;
    this.traceSlide(ball);
    x.stroke();
    x.strokeStyle = GOLD_DEEP;
    this.traceSlide(ball + thick);
    x.stroke();

    const floor = this.cup.y + ball;
    x.lineWidth = R * 0.05;
    x.strokeStyle = GOLD;
    x.beginPath();
    x.moveTo(this.cup.x + this.r * 1.6, floor);
    x.quadraticCurveTo(this.cup.x + ball * 1.8, floor, this.cup.x + ball * 1.9, this.cup.y - ball * 0.3);
    x.stroke();

    // Il collare sul vetro, dove comincia la discesa.
    x.save();
    x.translate(mouth.x, mouth.y);
    x.rotate(MOUTH_ANGLE);
    x.fillStyle = GOLD;
    x.beginPath();
    x.roundRect(-R * 0.03, -ball * 1.2, R * 0.075, ball * 2.2 + thick, R * 0.025);
    x.fill();
    x.restore();
  }

  /** Il piedino che regge il fondo dello scivolo. */
  private paintCup(): void {
    const { ctx: x, cup, R, h, unit } = this;
    const top = cup.y + this.r * 3.2;
    const foot = h - unit * 0.02;

    x.fillStyle = '#8f0055';
    x.beginPath();
    x.moveTo(cup.x - R * 0.07, top);
    x.lineTo(cup.x + R * 0.07, top);
    x.lineTo(cup.x + R * 0.16, foot);
    x.lineTo(cup.x - R * 0.16, foot);
    x.fill();

    x.lineCap = 'round';
    x.lineWidth = unit * 0.022;
    x.strokeStyle = GOLD;
    x.beginPath();
    x.moveTo(cup.x - R * 0.17, foot);
    x.lineTo(cup.x + R * 0.17, foot);
    x.stroke();
  }

  private paintGlobe(): void {
    const { ctx: x, cx, cy, R } = this;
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
      const from = this.before.get(b) ?? { x: b.position.x, y: b.position.y, angle: b.angle };
      x.translate(mix(from.x, b.position.x, this.blend), mix(from.y, b.position.y, this.blend));
      x.rotate(mix(from.angle, b.angle, this.blend));
      x.drawImage(sprite, -size / 2, -size / 2, size, size);
      x.restore();
    }

    x.fillStyle = 'rgba(255,255,255,.85)';
    for (const f of this.flakes) {
      x.beginPath();
      x.arc(mix(f.px, f.x, this.blend), mix(f.py, f.y, this.blend), f.size, 0, Math.PI * 2);
      x.fill();
    }

    const out = this.reveal;
    if (out && out.q > 0) {
      x.fillStyle = `rgba(11,17,36,${0.45 * out.q})`;
      x.fillRect(cx - R, cy - R, R * 2, R * 2);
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
  }

  /** Piedistallo fucsia con fasce d'oro e la targhetta dell'estrazione. */
  private paintBase(): void {
    const { ctx: x, cx, cy, R, h, unit } = this;
    const top = cy + R * 0.95;
    const bottom = h - unit * 0.02;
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

    x.lineWidth = unit * 0.028;
    x.beginPath();
    x.moveTo(cx - halfTop, top);
    x.quadraticCurveTo(cx, top + R * 0.16, cx + halfTop, top);
    x.stroke();
    x.lineWidth = unit * 0.022;
    x.beginPath();
    x.moveTo(cx - halfBottom, bottom);
    x.lineTo(cx + halfBottom, bottom);
    x.stroke();

    const plateW = R * 0.95;
    const plateH = unit * 0.085;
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
