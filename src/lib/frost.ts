import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

/**
 * 壁纸磨砂：由 Rust 读出桌面壁纸（已缩小 + 轻度模糊），
 * 前端按窗口在屏幕上的位置，把对应那一块壁纸作为玻璃底图。
 * 这样磨砂层和卡片是同一个元素，圆角 / 缩放 / 倾斜完全一致。
 */
type Mon = { x: number; y: number; w: number; h: number; image: string | null; img_w: number; img_h: number };
type Info = { position: 'fill' | 'fit' | 'stretch' | 'center' | 'tile' | 'span'; bg: string; monitors: Mon[]; sig: string };

/** 相对于窗口客户区左上角的壁纸图层（CSS px） */
export type FrostLayer = { image: string; bg: string; x: number; y: number; w: number; h: number; repeat: boolean } | null;

export function createFrost(onChange: (f: FrostLayer) => void) {
  const win = getCurrentWindow();
  let info: Info | null = null;
  let pos = { x: 0, y: 0 };
  let sf = 1;
  let disposed = false;

  function compute() {
    if (!info || !info.monitors.length) return onChange(null);
    const cx = pos.x + 120 * sf, cy = pos.y + 60 * sf; // 以卡片左上区域判断所在显示器
    const mons = info.monitors;
    const mon = mons.find((m) => cx >= m.x && cx < m.x + m.w && cy >= m.y && cy < m.y + m.h) ?? mons[0];
    if (!mon.image) return onChange(null);
    let box = { x: mon.x, y: mon.y, w: mon.w, h: mon.h };
    if (info.position === 'span') {
      const x0 = Math.min(...mons.map((m) => m.x)), y0 = Math.min(...mons.map((m) => m.y));
      const x1 = Math.max(...mons.map((m) => m.x + m.w)), y1 = Math.max(...mons.map((m) => m.y + m.h));
      box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    const iw = mon.img_w, ih = mon.img_h;
    let dw = box.w, dh = box.h;
    switch (info.position) {
      case 'fill': case 'span': { const s = Math.max(box.w / iw, box.h / ih); dw = iw * s; dh = ih * s; break; }
      case 'fit': { const s = Math.min(box.w / iw, box.h / ih); dw = iw * s; dh = ih * s; break; }
      case 'center': case 'tile': dw = iw; dh = ih; break;
    }
    const dx = info.position === 'tile' ? box.x : box.x + (box.w - dw) / 2;
    const dy = info.position === 'tile' ? box.y : box.y + (box.h - dh) / 2;
    onChange({
      image: mon.image, bg: info.bg,
      x: (dx - pos.x) / sf, y: (dy - pos.y) / sf, w: dw / sf, h: dh / sf,
      repeat: info.position === 'tile',
    });
  }

  async function refresh() {
    try {
      const sig = await invoke<string>('wallpaper_sig');
      if (info && info.sig === sig) return;
      info = await invoke<Info>('wallpaper_info');
      compute();
    } catch {
      info = null;
      onChange(null);
    }
  }

  /** 拖动时由调用方直接传入新位置（物理像素），避免等待系统事件 */
  function setPos(x: number, y: number) {
    pos = { x, y };
    compute();
  }

  (async () => {
    const p = await win.outerPosition();
    sf = await win.scaleFactor();
    pos = { x: p.x, y: p.y };
    await refresh();
  })();
  const t = setInterval(refresh, 15000);
  const un1 = win.onMoved(({ payload }) => setPos(payload.x, payload.y));
  const un2 = win.onScaleChanged(({ payload }) => { sf = payload.scaleFactor; compute(); });

  return {
    setPos,
    refresh,
    destroy() {
      if (disposed) return;
      disposed = true;
      clearInterval(t);
      un1.then((f) => f());
      un2.then((f) => f());
    },
  };
}

/**
 * 生成磨砂层的内联样式
 * offX/offY：玻璃元素左上角相对窗口的偏移（CSS px）
 * k：玻璃元素所在容器的缩放倍数（用户缩放）
 * pad：磨砂层向外扩出的边距（与 CSS inset 对应）
 */
export function frostStyle(f: FrostLayer, offX: number, offY: number, k = 1, pad = 40) {
  if (!f) return 'display:none';
  return [
    `background-image:url(${f.image})`,
    `background-color:${f.bg}`,
    `background-size:${f.w / k}px ${f.h / k}px`,
    `background-position:${(f.x - offX) / k + pad}px ${(f.y - offY) / k + pad}px`,
    `background-repeat:${f.repeat ? 'repeat' : 'no-repeat'}`,
  ].join(';');
}
