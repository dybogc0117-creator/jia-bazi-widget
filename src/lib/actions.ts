import { Spring, T } from './spring';

/**
 * Svelte action：按钮类元素统一的"按下下沉、松开过冲"手感
 * 使用独立的 CSS `scale` 属性，不与元素已有 transform 冲突
 */
export function press(node: HTMLElement, opts: { depth?: number } = {}) {
  const depth = opts.depth ?? 0.95;
  const s = new Spring(1, T.press);
  const off = s.on((v) => (node.style.scale = String(v)));
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    s.to(depth, T.press);
  };
  const up = () => {
    if (s.target !== 1) s.to(1, T.release);
  };
  node.addEventListener('pointerdown', down);
  node.addEventListener('pointerup', up);
  node.addEventListener('pointerleave', up);
  node.addEventListener('pointercancel', up);
  return {
    destroy() {
      off();
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointerup', up);
      node.removeEventListener('pointerleave', up);
      node.removeEventListener('pointercancel', up);
    },
  };
}

/** Svelte action：数值变化时弹簧过渡到目标 scale / opacity（用于高亮） */
export function springTo(node: HTMLElement, p: { scale?: number; opacity?: number }) {
  const sc = new Spring(p.scale ?? 1, T.hover);
  const op = new Spring(p.opacity ?? 1, T.hover);
  const o1 = sc.on((v) => (node.style.scale = String(v)));
  const o2 = op.on((v) => (node.style.opacity = String(v)));
  return {
    update(n: { scale?: number; opacity?: number }) {
      sc.to(n.scale ?? 1);
      op.to(n.opacity ?? 1);
    },
    destroy() { o1(); o2(); },
  };
}
