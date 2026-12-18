type MatterLib = typeof import('matter-js');

/** La pallina estratta scende nel tubicino, si ferma, poi viene in primo piano. */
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
  /** Raggio interno del tubicino sotto il globo, e altezza a cui finisce, sulla base. */
  private readonly tube: number;
  private readonly tubeEnd: number;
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
  private lastY = 0;
  private sparks: Spark[] = [];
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
    this.tube = this.r * 1.75;
    // Tra il globo e la base resta lo spazio per il tubicino.
    this.tubeEnd = this.cy + this.R + this.w * 0.2;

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

    for (const ball of this.balls) {
      this.pace.set(ball, 0.7 + Math.random() * 0.6);
    }

    this.flakes = Array.from({ length: FLAKES }, () => ({
      x: this.cx + (Math.random() - 0.5) * this.R * 2,
      y: this.cy + (Math.random() - 0.5) * this.R * 2,
      px: this.cx,
      py: this.cy,
      size: this.w * (0.002 + Math.random() * 0.005),
      fall: this.w * (0.0006 + Math.random() * 0.0012),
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
   * La pallina `n` lascia il mucchio, scende nel tubicino e viene in primo piano;
   * restituisce dove si trova a schermo.
   */
  async release(n: number): Promise<{ x: number; y: number; d: number }> {
    const body = this.balls.find((b) => Number(b.label) === n);
    const from = body ? { x: body.position.x, y: body.position.y } : { x: this.cx, y: this.cy };

    if (body) {
      this.M.Composite.remove(this.engine.world, body);
      this.balls = this.balls.filter((b) => b !== body);
    }

    const ball = (this.reveal = { n, ...from, radius: this.r, q: 0 });
    this.lastY = from.y;
    let landed = false;
    let burst = false;
    const rest = this.tubeEnd - this.tube;
    const inTube = this.r * 1.5;
    // La pallina salta su dal mucchio e ricade nel tubicino, in un unico movimento.
    const apex = Math.max(this.cy - this.R * 0.7, Math.min(from.y, this.cy + this.R * 0.8) - this.R * 0.25);

    await this.animate(DROP_MS, (q) => {
      const p = Math.min(1, q / 0.8);
      const bounce = q > 0.8 ? Math.sin(((q - 0.8) / 0.2) * Math.PI) * this.r * 0.7 : 0;

      ball.x = mix(from.x, this.cx, smooth(p / 0.6));
      ball.y = (1 - p) * (1 - p) * from.y + 2 * p * (1 - p) * apex + p * p * rest - bounce;
      ball.radius = mix(this.r, inTube, smooth(p));

      // Toccato il fondo: si schiaccia, il globo lo sente e si alza un po' di neve.
      if (!landed && q >= 0.8) {
        landed = true;
        this.jellySpeed += 0.11;
        this.tiltSpeed += 0.006;
        this.burst(this.cx, rest + inTube, 14, this.w * 0.007, '#ffffff');
      }
    });

    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));

    const target = this.R * 0.52;
    await this.animate(REVEAL_MS, (q) => {
      const ease = smooth(q);
      // Supera di poco la misura sul finale, poi si assesta.
      const overshoot = q > 0.6 ? Math.sin(((q - 0.6) / 0.4) * Math.PI) * target * 0.06 : 0;

      ball.y = mix(rest, this.cy, ease);
      ball.radius = mix(inTube, target, ease) + overshoot;
      ball.q = ease;

      if (!burst && q >= 0.6) {
        burst = true;
        this.jellySpeed += 0.07;
        this.burst(this.cx, this.cy, 56, this.w * 0.022, GOLD_LIGHT, target * 0.85);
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
        size: this.w * (0.008 + Math.random() * 0.016),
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

    // Cadendo la pallina si allunga, tanto più quanto va veloce.
    let stretch = 0;
    const out = this.reveal;
    if (out) {
      const fall = out.y - this.lastY;
      this.lastY = out.y;
      if (out.q === 0 && fall > 0) stretch = Math.min(0.18, fall / (this.r * 5));
    }
    this.jellySpeed = (this.jellySpeed - (stretch + this.jelly) * 0.2) * 0.8;
    this.jelly += this.jellySpeed;

    for (const spark of this.sparks) {
      spark.vx *= 0.93;
      spark.vy = spark.vy * 0.93 + this.w * 0.00045;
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

    Engine.update(this.engine, STEP_MS);
    this.stepEffects();

    for (const f of this.flakes) {
      f.px = f.x;
      f.py = f.y;
      f.phase += 0.03;
      f.x += Math.sin(f.phase) * this.w * 0.0008;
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
    this.paintTube();
    x.restore();

    this.paintBase();
    this.paintSparks();

    // Il numero estratto sta davanti a tutto.
    const out = this.reveal;
    if (out) {
      // Mentre lo si legge, il numero respira appena.
      const breath = out.q === 1 ? Math.sin((this.time - this.revealedAt) / 140) * 0.02 : 0;
      x.save();
      x.translate(out.x, out.y);
      x.scale(1 + this.jelly, 1 - this.jelly);
      this.paintBauble(x, 0, 0, Math.max(this.r, out.radius) * (1 + breath), out.n);
      x.restore();

      // Finché è nel tubicino, il riflesso del vetro le passa sopra.
      if (out.q === 0) {
        this.paintTubeShine();
      }
    }
  }

  /** Il tubicino di vetro da cui esce la pallina, con il collare d'oro. */
  private paintTube(): void {
    const { ctx: x, cx, cy, R, w, tube, tubeEnd } = this;
    const top = cy + R;

    x.beginPath();
    x.rect(cx - tube, top - w * 0.01, tube * 2, tubeEnd - top + w * 0.01);
    x.fillStyle = 'rgba(143,211,255,.16)';
    x.fill();
    x.lineWidth = R * 0.02;
    x.strokeStyle = 'rgba(207,232,255,.75)';
    x.stroke();

    x.fillStyle = GOLD;
    x.beginPath();
    x.roundRect(cx - tube * 1.4, top - w * 0.018, tube * 2.8, w * 0.03, w * 0.012);
    x.fill();
  }

  private paintTubeShine(): void {
    const { ctx: x, cx, cy, R, tube, tubeEnd } = this;

    x.lineCap = 'round';
    x.lineWidth = tube * 0.18;
    x.strokeStyle = 'rgba(255,255,255,.35)';
    x.beginPath();
    x.moveTo(cx - tube * 0.62, cy + R + tube * 0.6);
    x.lineTo(cx - tube * 0.62, tubeEnd - tube * 0.6);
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
  }

  /** Piedistallo fucsia con fasce d'oro e la targhetta dell'estrazione. */
  private paintBase(): void {
    const { ctx: x, cx, R, w, h } = this;
    // Il centro del bordo, che è curvo, tocca la fine del tubicino.
    const top = this.tubeEnd - R * 0.08;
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
