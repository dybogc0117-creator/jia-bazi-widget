/**
 * 轻量物理弹簧引擎
 * - 质量-弹簧-阻尼模型，半隐式欧拉 + 子步进（稳定）
 * - 所有弹簧共享一个 requestAnimationFrame 循环
 * - 可随时打断：改目标时保留当前速度
 * - 直接回调数值，不触发框架重渲染
 */

export type SpringCfg = {
  stiffness: number;
  damping: number;
  mass?: number;
  /** 判定静止的位移阈值（与数值量级相关） */
  restDelta?: number;
  restSpeed?: number;
};

/** 动效令牌：与《动效与交互设计》文档一致 */
export const T = {
  press: { stiffness: 700, damping: 38 },
  release: { stiffness: 420, damping: 20 },
  hover: { stiffness: 220, damping: 24 },
  layout: { stiffness: 300, damping: 30 },
  window: { stiffness: 340, damping: 26 },
  dismiss: { stiffness: 500, damping: 45 },
  roll: { stiffness: 260, damping: 22 },
  gentle: { stiffness: 120, damping: 20 },
} satisfies Record<string, SpringCfg>;

const reducedMQ = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const reducedMotion = () => !!reducedMQ?.matches;

const active = new Set<Spring>();
let raf = 0;
let last = 0;

function loop(t: number) {
  const dt = Math.min(0.064, Math.max(0.001, (t - last) / 1000));
  last = t;
  for (const s of active) if (s.step(dt)) active.delete(s);
  raf = active.size ? requestAnimationFrame(loop) : 0;
}

function wake(s: Spring) {
  active.add(s);
  if (!raf) {
    last = performance.now();
    raf = requestAnimationFrame(loop);
  }
}

export class Spring {
  value: number;
  target: number;
  velocity = 0;
  cfg: SpringCfg;
  private subs = new Set<(v: number, s: Spring) => void>();
  private waiters: (() => void)[] = [];

  constructor(value: number, cfg: SpringCfg = T.layout) {
    this.value = this.target = value;
    this.cfg = cfg;
  }

  /** 弹向目标；可附带初速度（例如松手速度） */
  to(target: number, cfg?: SpringCfg, velocity?: number): Promise<void> {
    this.target = target;
    if (cfg) this.cfg = cfg;
    if (velocity !== undefined) this.velocity = velocity;
    if (reducedMotion()) {
      this.set(target);
      return Promise.resolve();
    }
    if (this.value === target && this.velocity === 0) {
      this.flush();
      return Promise.resolve();
    }
    wake(this);
    return new Promise((r) => this.waiters.push(r));
  }

  /** 立即跳到某值（无动画） */
  set(v: number) {
    this.value = this.target = v;
    this.velocity = 0;
    active.delete(this);
    this.emit();
    this.flush();
  }

  /** 施加一个冲量 */
  impulse(v: number) {
    this.velocity += v;
    wake(this);
  }

  get moving() {
    return active.has(this);
  }

  step(dt: number): boolean {
    const { stiffness: k, damping: c, mass: m = 1 } = this.cfg;
    const n = Math.max(1, Math.ceil(dt * 240));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const f = -k * (this.value - this.target) - c * this.velocity;
      this.velocity += (f / m) * h;
      this.value += this.velocity * h;
    }
    const rd = this.cfg.restDelta ?? 0.001;
    const rs = this.cfg.restSpeed ?? 0.01;
    if (Math.abs(this.value - this.target) < rd && Math.abs(this.velocity) < rs) {
      this.value = this.target;
      this.velocity = 0;
      this.emit();
      this.flush();
      return true;
    }
    this.emit();
    return false;
  }

  on(fn: (v: number, s: Spring) => void): () => void {
    this.subs.add(fn);
    fn(this.value, this);
    return () => this.subs.delete(fn);
  }

  private emit() {
    for (const f of this.subs) f(this.value, this);
  }
  private flush() {
    const w = this.waiters;
    this.waiters = [];
    w.forEach((r) => r());
  }
}

/** 一组弹簧合成一个样式写入（transform 等），每帧最多写一次 */
export function composite<K extends string>(
  springs: Record<K, Spring>,
  write: (v: Record<K, number>) => void,
): () => void {
  let queued = false;
  const vals = {} as Record<K, number>;
  const flush = () => {
    queued = false;
    for (const k in springs) vals[k] = springs[k].value;
    write(vals);
  };
  const offs = Object.values<Spring>(springs).map((s) =>
    s.on(() => {
      if (!queued) {
        queued = true;
        queueMicrotask(flush);
      }
    }),
  );
  flush();
  return () => offs.forEach((o) => o());
}

/**
 * 把弹簧响应曲线预计算成 easing（用于 Svelte 进出场过渡）
 * 返回的 easing 允许超过 1（过冲）
 */
export function springCurve(cfg: SpringCfg, from = 0) {
  const k = cfg.stiffness, c = cfg.damping, m = cfg.mass ?? 1;
  const h = 1 / 240;
  let x = from, v = 0, t = 0;
  const samples: number[] = [x];
  while (t < 3) {
    const f = -k * (x - 1) - c * v;
    v += (f / m) * h;
    x += v * h;
    t += h;
    samples.push(x);
    if (Math.abs(x - 1) < 0.0008 && Math.abs(v) < 0.01) break;
  }
  const duration = Math.round(t * 1000);
  const easing = (p: number) => {
    if (p <= 0) return from;
    if (p >= 1) return 1;
    const i = p * (samples.length - 1);
    const a = Math.floor(i);
    return samples[a] + (samples[Math.min(a + 1, samples.length - 1)] - samples[a]) * (i - a);
  };
  return { duration: reducedMotion() ? 120 : duration, easing };
}

/** 橡皮筋阻力：超出范围后越拉越难 */
export function rubber(x: number, min: number, max: number, k = 0.55, dim = 1) {
  if (x < min) return min - (1 - 1 / (((min - x) * k) / dim + 1)) * dim;
  if (x > max) return max + (1 - 1 / (((x - max) * k) / dim + 1)) * dim;
  return x;
}

export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
