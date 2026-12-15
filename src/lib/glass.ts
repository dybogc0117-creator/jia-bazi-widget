import { invoke } from '@tauri-apps/api/core';

/**
 * 原生实时毛玻璃桥接（Windows.UI.Composition HostBackdropBrush + GaussianBlurEffect）
 * 支持同一窗口内的多个独立玻璃槽位（slot，默认为 'main'；右键菜单用 'main' + 'sub'）。
 */
export type GlassHandle = {
  readonly native: boolean;
  /** 把卡片元素当前的实际边界、圆角（CSS px）与透明度同步到原生玻璃层 */
  sync: (el: HTMLElement | null, radiusCss: number, opacity?: number, slot?: string) => void;
  /** 隐藏某个槽位的原生玻璃 */
  hide: (slot?: string) => void;
  /** 采样卡片四周的真实屏幕平均亮度 (0..1) */
  sampleLuma: (winX: number, winY: number, el: HTMLElement | null) => Promise<number | null>;
};

export async function attachGlass(blur = 24): Promise<GlassHandle> {
  let native = false;
  try {
    native = await invoke<boolean>('glass_attach', { blur });
  } catch {
    native = false;
  }

  const lastKey = new Map<string, string>();
  const pending = new Map<string, [number, number, number, number, number, number]>();
  const sending = new Set<string>();

  function flush(slot: string) {
    if (!native || sending.has(slot)) return;
    const p = pending.get(slot);
    if (!p) return;
    pending.delete(slot);
    sending.add(slot);
    const [x, y, w, h, r, o] = p;
    invoke('glass_update', { slot, x, y, w, h, r, o })
      .catch(() => {})
      .finally(() => {
        sending.delete(slot);
        if (pending.has(slot)) flush(slot);
      });
  }

  function push(slot: string, x: number, y: number, w: number, h: number, r: number, o: number) {
    if (!native) return;
    const key = `${Math.round(x * 2)},${Math.round(y * 2)},${Math.round(w * 2)},${Math.round(h * 2)},${Math.round(r * 2)},${Math.round(o * 100)}`;
    if (key === lastKey.get(slot)) return;
    lastKey.set(slot, key);
    pending.set(slot, [x, y, w, h, r, o]);
    flush(slot);
  }

  return {
    get native() {
      return native;
    },
    sync(el, radiusCss, opacity = 1, slot = 'main') {
      if (!native || !el) return;
      const dpr = window.devicePixelRatio || 1;
      const rect = el.getBoundingClientRect();
      const inset = 0.5 * dpr;
      const w = Math.max(0, rect.width * dpr - inset * 2);
      const h = Math.max(0, rect.height * dpr - inset * 2);
      const r = Math.min(radiusCss * dpr, w / 2, h / 2);
      push(slot, rect.left * dpr + inset, rect.top * dpr + inset, w, h, r, opacity);
    },
    hide(slot = 'main') {
      push(slot, 0, 0, 0, 0, 0, 0);
    },
    async sampleLuma(winX, winY, el) {
      if (!el) return null;
      const dpr = window.devicePixelRatio || 1;
      const rect = el.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return null;
      try {
        return await invoke<number | null>('backdrop_luma', {
          x: Math.round(winX + rect.left * dpr),
          y: Math.round(winY + rect.top * dpr),
          w: Math.round(rect.width * dpr),
          h: Math.round(rect.height * dpr),
        });
      } catch {
        return null;
      }
    },
  };
}
