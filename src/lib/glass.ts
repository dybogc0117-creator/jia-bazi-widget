import { invoke } from '@tauri-apps/api/core';

export const isMac =
  typeof navigator !== 'undefined' && /Mac|Darwin/i.test(navigator.platform || navigator.userAgent);

/**
 * 原生实时毛玻璃桥接（Windows: HostBackdropBrush + GaussianBlurEffect；macOS: NSVisualEffectView）
 * 支持同一窗口内的多个独立玻璃槽位（slot，默认为 'main'；右键菜单用 'main' + 'sub'）。
 */
export type GlassHandle = {
  readonly native: boolean;
  /** 把卡片元素当前的实际边界、圆角（CSS px）与透明度同步到原生玻璃层 */
  sync: (el: HTMLElement | null, radiusCss: number, opacity?: number, slot?: string) => Promise<void>;
  /** 直接用 CSS 像素矩形同步到原生玻璃层，并在 Rust 端提交完成后 resolve */
  syncRect: (
    leftCss: number,
    topCss: number,
    widthCss: number,
    heightCss: number,
    radiusCss: number,
    opacity?: number,
    slot?: string,
  ) => Promise<void>;
  /** 同步深/浅色外观到原生材质（macOS NSVisualEffectView 使用，Windows 为空操作） */
  setTheme: (dark: boolean) => void;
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
  const waiters = new Map<string, (() => void)[]>();
  const sending = new Set<string>();

  function resolveWaiters(slot: string) {
    const list = waiters.get(slot);
    if (!list?.length) return;
    waiters.delete(slot);
    for (const fn of list) fn();
  }

  function flush(slot: string) {
    if (!native || sending.has(slot)) return;
    const p = pending.get(slot);
    if (!p) {
      resolveWaiters(slot);
      return;
    }
    pending.delete(slot);
    const batchWaiters = waiters.get(slot) ?? [];
    waiters.delete(slot);
    sending.add(slot);
    const [x, y, w, h, r, o] = p;
    invoke('glass_update', { slot, x, y, w, h, r, o })
      .catch(() => {})
      .finally(() => {
        sending.delete(slot);
        for (const fn of batchWaiters) fn();
        if (pending.has(slot)) flush(slot);
        else resolveWaiters(slot);
      });
  }

  function push(slot: string, x: number, y: number, w: number, h: number, r: number, o: number): Promise<void> {
    if (!native) return Promise.resolve();
    const winTag = isMac ? `,${window.innerWidth}x${window.innerHeight}` : '';
    const key = `${Math.round(x * 2)},${Math.round(y * 2)},${Math.round(w * 2)},${Math.round(h * 2)},${Math.round(r * 2)},${Math.round(o * 100)}${winTag}`;
    if (key === lastKey.get(slot) && !sending.has(slot) && !pending.has(slot)) {
      return Promise.resolve();
    }
    lastKey.set(slot, key);
    pending.set(slot, [x, y, w, h, r, o]);
    return new Promise<void>((resolve) => {
      const list = waiters.get(slot) ?? [];
      list.push(resolve);
      waiters.set(slot, list);
      flush(slot);
    });
  }

  function syncRect(
    leftCss: number,
    topCss: number,
    widthCss: number,
    heightCss: number,
    radiusCss: number,
    opacity = 1,
    slot = 'main',
  ): Promise<void> {
    if (!native) return Promise.resolve();
    const dpr = window.devicePixelRatio || 1;
    // 内缩 1px（Windows 1px 描边覆盖）；macOS 使用 0.5px 细描边，内缩 0.5px 避免留缝
    const insetCss = isMac ? 0.5 : 1.0;
    const inset = insetCss * dpr;
    const w = Math.max(0, widthCss * dpr - inset * 2);
    const h = Math.max(0, heightCss * dpr - inset * 2);
    const r = Math.max(0, Math.min((isMac ? radiusCss - insetCss : radiusCss) * dpr, w / 2, h / 2));
    return push(slot, leftCss * dpr + inset, topCss * dpr + inset, w, h, r, opacity);
  }

  let lastDark: boolean | null = null;

  return {
    get native() {
      return native;
    },
    sync(el, radiusCss, opacity = 1, slot = 'main') {
      if (!native || !el) return Promise.resolve();
      const rect = el.getBoundingClientRect();
      return syncRect(rect.left, rect.top, rect.width, rect.height, radiusCss, opacity, slot);
    },
    syncRect,
    setTheme(dark: boolean) {
      if (!native || !isMac || lastDark === dark) return;
      lastDark = dark;
      void invoke('glass_theme', { dark }).catch(() => {});
    },
    hide(slot = 'main') {
      void push(slot, 0, 0, 0, 0, 0, 0);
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
