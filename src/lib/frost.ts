import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

/**
 * 壁纸磨砂：由 Rust 读出桌面壁纸（已缩小 + 轻度模糊），
 * 前端按窗口在屏幕上的位置，把对应那一块壁纸作为玻璃底图。
 * 这样磨砂层和卡片是同一个元素，圆角 / 缩放 / 倾斜完全一致。
 */
type Rect = { x: number; y: number; w: number; h: number };
type Mon = { screen: Rect; draw: Rect; repeat: boolean; bg: number[]; image: string | null };
type Info = { monitors: Mon[]; sig: string };

/** 相对于窗口客户区左上角的壁纸图层（CSS px） */
export type FrostLayer = { image: string | null; bg: string; x: number; y: number; w: number; h: number; repeat: boolean } | null;

export function createFrost(onChange: (f: FrostLayer) => void) {
  const win = getCurrentWindow();
  let info: Info | null = null;
  let pos = { x: 0, y: 0 };
  let sf = 1;
  let disposed = false;

  function compute() {
    if (disposed) return;
    if (!info || !info.monitors.length) return onChange(null);
    const cx = pos.x + 120 * sf, cy = pos.y + 60 * sf; // 以卡片左上区域判断所在显示器
    const mon = info.monitors.find(({ screen: m }) =>
      cx >= m.x && cx < m.x + m.w && cy >= m.y && cy < m.y + m.h) ?? info.monitors[0];
    const { x, y, w, h } = mon.draw;
    onChange({
      image: mon.image, bg: `rgb(${mon.bg.join(',')})`,
      x: (x - pos.x) / sf, y: (y - pos.y) / sf, w: w / sf, h: h / sf,
      repeat: mon.repeat,
    });
  }

  async function refresh() {
    try {
      const sig = await invoke<string>('wallpaper_sig');
      if (info && info.sig === sig) return;
      info = await invoke<Info>('wallpaper_info');
      compute();
    } catch {
      // 暂时取不到屏幕（切换桌面或唤醒）时，保留上一次成功的结果。
      if (!disposed && !info) onChange(null);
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
  if (!f.image) return `background-color:${f.bg}`;
  return [
    `background-image:url(${f.image})`,
    `background-color:${f.bg}`,
    `background-size:${f.w / k}px ${f.h / k}px`,
    `background-position:${(f.x - offX) / k + pad}px ${(f.y - offY) / k + pad}px`,
    `background-repeat:${f.repeat ? 'repeat' : 'no-repeat'}`,
  ].join(';');
}
