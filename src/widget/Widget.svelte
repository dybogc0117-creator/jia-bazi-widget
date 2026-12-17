<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { getCurrentWindow, LogicalSize, PhysicalPosition, cursorPosition, availableMonitors, type Monitor } from '@tauri-apps/api/window';
  import { emit, listen } from '@tauri-apps/api/event';
  import { invoke } from '@tauri-apps/api/core';
  import { settings, natal, update, isDark, watchTime, type Layout, type Profile } from '../lib/settings.svelte';
  import { Spring, T, composite, springCurve, rubber, clamp } from '../lib/spring';
  import { attachGlass, isMac, type GlassHandle } from '../lib/glass';
  import { createFrost, frostStyle, type FrostLayer } from '../lib/frost';
  import { pillarsAt, summarize, lunarLabel, type Pillar } from '../lib/bazi';
  import CardFour from './CardFour.svelte';
  import Capsule from './Capsule.svelte';
  import MiniDay from './MiniDay.svelte';
  import Onboarding from './Onboarding.svelte';

  const win = getCurrentWindow();
  /** 窗口四周透明留白：给阴影、浮起、过冲留空间 */
  const M = 36;

  // ---------------- 数据 ----------------
  let now = $state(new Date());
  const stopClock = watchTime(t => (now = t));
  const tp = $derived<Pillar[]>(pillarsAt(now));
  const sum = $derived(natal.chart && natal.xy && summarize(tp, natal.chart, natal.xy, settings.extRel));
  const me = $derived(natal.chart?.dayMaster ?? '己');
  let bgLuma = $state<number | null>(null);
  const dark = $derived(isDark(now, bgLuma));
  const lunar = $derived(lunarLabel(now));
  let editing = $state(false);
  const mode = $derived<Layout | 'onboard'>(settings.profile && !editing ? settings.layout : 'onboard');

  /** 根据背后真实亮度动态平衡通透感与乳白纯净度 */
  const veilStyle = $derived.by(() => {
    const l = bgLuma ?? 0.55;
    if (dark) {
      const v = clamp(0.58 + l * 0.12, 0.58, 0.70);
      return `--veil:${v.toFixed(2)}`;
    }
    const v = clamp(0.66 - l * 0.11, 0.55, 0.66);
    const edge = l > 0.76 ? 'rgba(20, 24, 40, .12)' : 'rgba(255, 255, 255, .78)';
    return `--veil:${v.toFixed(2)};--edge-dyn:${edge}`;
  });

  // ---------------- 弹簧 ----------------
  const W = new Spring(308, { ...T.layout, restDelta: 0.1 });
  const H = new Spring(160, { ...T.layout, restDelta: 0.1 });
  const R = new Spring(24, { ...T.layout, restDelta: 0.05 });
  const sc = new Spring(1, T.hover);
  const ty = new Spring(0, T.hover);
  const rx = new Spring(0, T.hover);
  const ry = new Spring(0, T.hover);
  const lift = new Spring(0, T.hover);
  const sheen = new Spring(0, T.hover);
  const us = new Spring(settings.scale || 1, T.layout);
  const px = new Spring(0, { ...T.layout, restDelta: 0.5 });
  const py = new Spring(0, { ...T.layout, restDelta: 0.5 });

  let stageEl: HTMLDivElement;
  let zoomEl: HTMLDivElement;
  let cardEl: HTMLDivElement;
  let sheenEl: HTMLDivElement;
  let frostEl: HTMLDivElement;
  let glass: GlassHandle | null = null;
  let nativeGlass = $state(false);
  let frost: FrostLayer = null;
  let hasFrost = $state(false);

  /** 菜单 / 详情 / 托盘悬停状态：操作期间绝不让小卡片沉到底层 */
  let menuOpen = false;
  let detailOpen = false;
  let trayHovering = false;

  /** 当前已提交到 DOM 的缩放/尺寸，用于缩小动画时严格执行「玻璃先缩、卡片后缩」避免跨进程穿帮 */
  let domZoom = settings.scale || 1;
  let domW = 308;
  let domH = 160;
  let domR = 24;
  let shrinkPending = 0;
  let geomGen = 0;
  let appliedGen = 0;

  function syncGlass(): Promise<void> {
    if (!glass?.native || !cardEl) return Promise.resolve();
    return glass.sync(cardEl, domR * domZoom * sc.value, 1);
  }

  /**
   * 玻璃优先同步几何：
   * - 变大时：先放大 DOM 卡片，再放大底层毛玻璃（毛玻璃始终在卡片之内）
   * - 变小时：先将底层毛玻璃按速度前瞻一步缩到目标尺寸并等待 DWM 提交一帧，再按帧序平滑缩小 DOM 卡片，
   *   保持 60fps 流畅弹簧的同时，从根源消除快速缩放/复原时毛玻璃滞后露出卡片边缘的穿帮现象。
   */
  function commitGeometry(nextW: number, nextH: number, nextR: number, nextZoom: number) {
    if (!cardEl) return;
    const prevEffW = domW * domZoom;
    const prevEffH = domH * domZoom;
    const nextEffW = nextW * nextZoom;
    const nextEffH = nextH * nextZoom;
    const shrinking = glass?.native && (nextEffW < prevEffW - 0.3 || nextEffH < prevEffH - 0.3);

    const applyDom = () => {
      domW = nextW;
      domH = nextH;
      domR = nextR;
      domZoom = nextZoom;
      cardEl.style.width = `${nextW}px`;
      cardEl.style.height = `${nextH}px`;
      cardEl.style.borderRadius = `${nextR}px`;
      if (zoomEl) zoomEl.style.zoom = String(nextZoom);
      applyFrost();
    };

    if (!shrinking) {
      appliedGen = ++geomGen;
      applyDom();
      void syncGlass();
      return;
    }

    const gen = ++geomGen;
    shrinkPending++;
    // 缩小期间对毛玻璃做 ~2.5 帧速度前瞻（严格钳位在 [target, current] 内），彻底抵消 DWM 跨进程合成延迟
    const leadZoom =
      us.velocity < -0.01
        ? clamp(nextZoom + us.velocity * 0.042, Math.min(us.target, nextZoom), nextZoom)
        : nextZoom;
    const leadW =
      W.velocity < -1 ? clamp(nextW + W.velocity * 0.042, Math.min(W.target, nextW), nextW) : nextW;
    const leadH =
      H.velocity < -1 ? clamp(nextH + H.velocity * 0.042, Math.min(H.target, nextH), nextH) : nextH;
    const gw = leadW * leadZoom * sc.value;
    const gh = leadH * leadZoom * sc.value;
    const gl = M + (leadW * leadZoom - gw) / 2;
    const gt = M + ty.value * leadZoom + (leadH * leadZoom - gh) / 2;

    void glass!
      .syncRect(gl, gt, gw, gh, nextR * leadZoom * sc.value, 1)
      .then(() => new Promise<void>((r) => requestAnimationFrame(() => r())))
      .then(() => {
        shrinkPending = Math.max(0, shrinkPending - 1);
        if (gen <= appliedGen) return;
        appliedGen = gen;
        applyDom();
        // 动画刚落稳时用真实 DOM 边界做一次像素级锁定
        if (shrinkPending === 0 && !us.moving && !W.moving && !H.moving) {
          void syncGlass();
        }
      });
  }

  function applyFrost() {
    if (frostEl) frostEl.style.cssText = glass?.native ? 'display:none' : frostStyle(frost, M, M, us.value);
  }

  async function sampleBackdrop() {
    if (!shown || !glass || !cardEl) return;
    const l = await glass.sampleLuma(winPos.x, winPos.y, cardEl);
    if (l !== null) bgLuma = l;
  }

  // ---------------- 窗口几何 ----------------
  let sf = 1;
  let winPos = { x: 0, y: 0 };
  let shown = false;
  let wheelScaling = false;
  let winSize = { w: 0, h: 0 };
  let frostCtl: ReturnType<typeof createFrost> | null = null;

  function needSize() {
    const s = Math.max(us.value, us.target, domZoom, wheelScaling ? 1.75 : 0) * 1.04;
    return {
      w: Math.ceil(Math.max(W.value, W.target, domW) * s + 2 * M),
      h: Math.ceil(Math.max(H.value, H.target, domH) * s + 2 * M),
    };
  }
  async function syncWindow(allowShrink = false) {
    const n = needSize();
    if (n.w < 60 || n.h < 60) return;
    const targetW = allowShrink ? n.w : Math.max(n.w, winSize.w);
    const targetH = allowShrink ? n.h : Math.max(n.h, winSize.h);
    if (Math.abs(targetW - winSize.w) < 1 && Math.abs(targetH - winSize.h) < 1) return;
    winSize = { w: targetW, h: targetH };
    await win.setSize(new LogicalSize(targetW, targetH));
    await syncGlass();
  }
  let shrinkT: ReturnType<typeof setTimeout> | undefined;
  function scheduleShrink() {
    clearTimeout(shrinkT);
    shrinkT = setTimeout(async () => {
      if (!W.moving && !H.moving && !us.moving && !wheelScaling && shrinkPending === 0) {
        // 先确保原生毛玻璃已完全提交到静止尺寸，再收缩窗口边界，杜绝直角裁切
        await syncGlass();
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        await syncWindow(true);
      } else {
        scheduleShrink();
      }
    }, 180);
  }

  let posQueued: { x: number; y: number } | null = null;
  function setPos(x: number, y: number) {
    winPos = { x, y };
    frostCtl?.setPos(x, y);
    if (!posQueued) requestAnimationFrame(() => {
      const p = posQueued!;
      posQueued = null;
      win.setPosition(new PhysicalPosition(p.x, p.y));
    });
    posQueued = { x, y };
  }

  let activeNode: HTMLElement | null = null;
  function measure(node: HTMLElement) {
    activeNode = node;
    const ro = new ResizeObserver(() => {
      if (node !== activeNode) return;
      setTarget(node.offsetWidth, node.offsetHeight);
    });
    ro.observe(node);
    return {
      destroy() {
        ro.disconnect();
        if (activeNode === node) activeNode = null;
      },
    };
  }
  let first = true;
  async function setTarget(w: number, h: number) {
    if (w < 20 || h < 20) return;
    const r = mode === 'capsule' ? h / 2 : mode === 'mini' ? 28 : 24;
    if (first) {
      first = false;
      W.set(w); H.set(h); R.set(r);
    } else {
      W.to(w); H.to(h); R.to(r);
    }
    await syncWindow();
    scheduleShrink();
    if (!shown) {
      shown = true;
      await placeInitial();
      await win.show();
      syncGlass();
      summon(settings.profile ? 6000 : 0);
      setTimeout(sampleBackdrop, 250);
    }
  }

  // ---------------- 召唤与层级管理 ----------------
  let summoned = false;
  let summonT: ReturnType<typeof setTimeout> | undefined;
  let editOpenedAt = 0;

  async function summon(ms = 6000, focus = false) {
    summoned = true;
    clearTimeout(summonT);
    if (ignoring) {
      ignoring = false;
      await win.setIgnoreCursorEvents(false).catch(() => {});
    }
    await invoke('widget_set_level', { level: 'top' }).catch(async () => {
      await win.setAlwaysOnBottom(false);
      await win.setAlwaysOnTop(true);
    });
    await win.show();
    if (focus) await win.setFocus().catch(() => {});
    syncGlass();
    sc.set(0.92);
    sc.to(1, T.release);
    lift.set(1.0);
    lift.to(hovering && mode !== 'onboard' ? 0.5 : 0, T.gentle);
    if (ms > 0) summonT = setTimeout(releaseSummon, ms);
    setTimeout(sampleBackdrop, 200);
  }

  async function releaseSummon() {
    if (!summoned) return;
    // 正在操作菜单、详情、拖动、悬停卡片、悬停托盘图标或录入生辰时绝不沉底
    if (down || hovering || trayHovering || menuOpen || detailOpen || mode === 'onboard') {
      summonT = setTimeout(releaseSummon, 1500);
      return;
    }
    summoned = false;
    await applyLevel(settings.level);
    setTimeout(sampleBackdrop, 300);
  }

  async function applyLevel(lv: string) {
    // 菜单 / 详情打开中且选了桌面层时，等关闭后再沉底，避免"调着调着本体不见了"
    if (summoned) return;
    if (lv === 'desktop' && (menuOpen || detailOpen || mode === 'onboard')) return;
    await invoke('widget_set_level', { level: lv }).catch(async () => {
      await win.setAlwaysOnTop(lv === 'top');
      await win.setAlwaysOnBottom(lv === 'desktop');
    });
  }

  async function workAreaOf(x: number, y: number) {
    const mons: Monitor[] = await availableMonitors();
    const m = mons.find((m) => x >= m.position.x && x < m.position.x + m.size.width && y >= m.position.y && y < m.position.y + m.size.height) ?? mons[0];
    const wa = (m as any).workArea ?? { position: m.position, size: m.size };
    return { x: wa.position.x, y: wa.position.y, w: wa.size.width, h: wa.size.height };
  }

  async function placeDefault() {
    sf = await win.scaleFactor();
    const p = await win.outerPosition();
    const wa = await workAreaOf(p.x, p.y);
    setPos(Math.round(wa.x + wa.w - (W.value + M + 24) * sf), Math.round(wa.y + (24 - M) * sf));
    await update({ pos: { ...winPos } });
  }

  async function placeInitial() {
    sf = await win.scaleFactor();
    if (settings.pos) {
      // 检查保存的坐标是否仍在当前任意显示器范围内
      const mons = await availableMonitors();
      const cx = settings.pos.x + (M + 60) * sf, cy = settings.pos.y + (M + 40) * sf;
      const onScreen = mons.some((m) => cx >= m.position.x && cx <= m.position.x + m.size.width && cy >= m.position.y && cy <= m.position.y + m.size.height);
      if (onScreen) {
        setPos(settings.pos.x, settings.pos.y);
        await snapAndSave(false);
        return;
      }
    }
    await placeDefault();
  }

  let snapping = false;
  async function snapAndSave(animate = true) {
    const cw = W.value * us.value * sf, ch = H.value * us.value * sf;
    const cx = winPos.x + M * sf, cy = winPos.y + M * sf;
    const wa = await workAreaOf(cx + cw / 2, cy + ch / 2);
    const gap = 12 * sf, th = 18 * sf;
    let tx = cx, ty0 = cy;
    if (tx - wa.x < th) tx = wa.x + gap;
    if (wa.x + wa.w - (tx + cw) < th) tx = wa.x + wa.w - cw - gap;
    if (ty0 - wa.y < th) ty0 = wa.y + gap;
    if (wa.y + wa.h - (ty0 + ch) < th) ty0 = wa.y + wa.h - ch - gap;
    const nx = Math.round(tx - M * sf), ny = Math.round(ty0 - M * sf);
    if (nx !== winPos.x || ny !== winPos.y) {
      if (animate) {
        px.set(winPos.x); py.set(winPos.y);
        snapping = true;
        await Promise.all([px.to(nx, T.layout), py.to(ny, T.layout)]);
        snapping = false;
      } else setPos(nx, ny);
    }
    await update({ pos: { ...winPos } });
    setTimeout(sampleBackdrop, 120);
  }

  // ---------------- 指针交互 ----------------
  let hovering = false;
  let down: { sx: number; sy: number; wx: number; wy: number } | null = null;
  let dragging = false;
  let last = { x: 0, y: 0, t: 0 };
  let vx = 0, vy = 0;
  let tiltT: ReturnType<typeof setTimeout> | undefined;

  const interactive = (e: Event) => !!(e.target as HTMLElement).closest('input,button,select,option,label,textarea,.wheel,.list');

  function onEnter() {
    hovering = true;
    if (down || mode === 'onboard') return;
    ty.to(-2, T.hover);
    lift.to(0.55, T.hover);
    sheen.to(1, T.hover);
  }
  function onLeave() {
    hovering = false;
    if (down) return;
    ty.to(0, T.hover);
    sc.to(1, T.hover);
    lift.to(0, T.hover);
    sheen.to(0, T.hover);
    rx.to(0, T.hover);
    ry.to(0, T.hover);
  }
  function onDown(e: PointerEvent) {
    if (e.button !== 0 || interactive(e)) return;
    cardEl.setPointerCapture(e.pointerId);
    down = { sx: e.screenX, sy: e.screenY, wx: winPos.x, wy: winPos.y };
    last = { x: e.screenX, y: e.screenY, t: performance.now() };
    vx = vy = 0;
    px.set(winPos.x); py.set(winPos.y); snapping = false;
    if (mode !== 'onboard') {
      sc.to(0.97, T.press);
      ty.to(1, T.press);
      lift.to(0.05, T.press);
      sheen.to(0.45, T.press);
    }
  }
  function onMove(e: PointerEvent) {
    const r = cardEl.getBoundingClientRect();
    const lx = (e.clientX - r.left) / r.width, ly = (e.clientY - r.top) / r.height;
    cardEl.style.setProperty('--mx', `${lx * 100}%`);
    cardEl.style.setProperty('--my', `${ly * 100}%`);
    if (!down) return;
    const dx = e.screenX - down.sx, dy = e.screenY - down.sy;
    if (!dragging && Math.hypot(dx, dy) > 4) {
      dragging = true;
      sc.to(1.02, T.hover);
      ty.to(-3, T.hover);
      lift.to(1, T.hover);
      sheen.to(0.2, T.hover);
    }
    if (!dragging) return;
    const dpr = window.devicePixelRatio || sf;
    setPos(Math.round(down.wx + dx * dpr), Math.round(down.wy + dy * dpr));
    const t = performance.now(), dt = Math.max(8, t - last.t);
    vx = vx * 0.6 + ((e.screenX - last.x) / dt) * 1000 * 0.4;
    vy = vy * 0.6 + ((e.screenY - last.y) / dt) * 1000 * 0.4;
    last = { x: e.screenX, y: e.screenY, t };
    ry.to(clamp(vx / 550, -2.5, 2.5), T.hover);
    rx.to(clamp(-vy / 550, -2.5, 2.5), T.hover);
    clearTimeout(tiltT);
    tiltT = setTimeout(() => { rx.to(0, T.hover); ry.to(0, T.hover); }, 70);
  }
  function onUp(e: PointerEvent) {
    if (!down) return;
    try { cardEl.releasePointerCapture(e.pointerId); } catch {}
    const wasDrag = dragging;
    down = null;
    dragging = false;
    if (wasDrag) {
      sc.to(1, T.layout);
      ty.to(hovering && mode !== 'onboard' ? -2 : 0, T.layout);
      lift.to(hovering && mode !== 'onboard' ? 0.55 : 0, T.layout);
      sheen.to(hovering && mode !== 'onboard' ? 1 : 0, T.hover);
      rx.to(0, T.layout); ry.to(0, T.layout);
      snapAndSave();
    } else {
      sc.to(1, T.release);
      ty.to(hovering && mode !== 'onboard' ? -2 : 0, T.release);
      lift.to(hovering && mode !== 'onboard' ? 0.55 : 0, T.release);
      sheen.to(hovering && mode !== 'onboard' ? 1 : 0, T.hover);
      if (mode !== 'onboard' && e.type === 'pointerup') setTimeout(openDetail, 70);
    }
  }

  async function openDetail() {
    await emit('detail:toggle', {
      x: winPos.x + M * sf, y: winPos.y + M * sf,
      w: W.value * us.value * sf, h: H.value * us.value * sf,
    });
  }

  // ---------------- Ctrl + 滚轮：阻尼缩放 + 橡皮筋 ----------------
  let raw = settings.scale || 1;
  let wheelT: ReturnType<typeof setTimeout> | undefined;
  function onWheel(e: WheelEvent) {
    if (!e.ctrlKey || mode === 'onboard') return;
    e.preventDefault();
    if (!wheelScaling) { wheelScaling = true; raw = us.target; syncWindow(); }
    raw = clamp(raw * Math.exp(-e.deltaY * 0.0011), 0.55, 2.1);
    us.to(rubber(raw, 0.8, 1.6, 3, 0.1), T.layout);
    clearTimeout(wheelT);
    wheelT = setTimeout(async () => {
      raw = clamp(raw, 0.8, 1.6);
      const p = us.to(raw, T.release);
      update({ scale: +raw.toFixed(3) });
      await p;
      wheelScaling = false;
      scheduleShrink();
    }, 220);
  }

  // ---------------- 右键自定义磨砂菜单 ----------------
  async function onMenu(e: MouseEvent) {
    e.preventDefault();
    // 菜单打开期间暂停任何沉底倒计时，避免调着调着小卡片消失
    clearTimeout(summonT);
    try {
      const c = await cursorPosition();
      await emit('menu:open', { x: c.x, y: c.y, hasProfile: !!settings.profile });
    } catch {
      const dpr = window.devicePixelRatio || sf;
      await emit('menu:open', {
        x: Math.round(winPos.x + e.clientX * dpr),
        y: Math.round(winPos.y + e.clientY * dpr),
        hasProfile: !!settings.profile,
      });
    }
  }

  // ---------------- 重新录入生辰：打开 / 完成 / 取消回退 ----------------
  async function startEdit() {
    editOpenedAt = Date.now();
    editing = true;
    await summon(0, true);
  }
  async function onFinish(p: Profile) {
    editing = false;
    const prev = settings.profile?.solar;
    const sameBirth = prev && prev.y === p.solar.y && prev.m === p.solar.m && prev.d === p.solar.d
      && prev.h === p.solar.h && prev.mi === p.solar.mi;
    await update({ profile: p, customXi: sameBirth ? settings.customXi : null });
    clearTimeout(summonT);
    summonT = setTimeout(releaseSummon, 3000);
  }
  function cancelEdit() {
    if (!editing || !settings.profile) return;
    editing = false;
    clearTimeout(summonT);
    summonT = setTimeout(releaseSummon, 2000);
  }
  function onRootDown(e: PointerEvent) {
    // 录入生辰状态下点击卡片外透明留白区域，直接取消回退
    if (e.target === e.currentTarget && editing && settings.profile) cancelEdit();
  }

  // ---------------- 生命周期（使用 onMount，绝不因响应式状态重跑销毁监听） ----------------
  onMount(() => {
    const offs = [
      composite({ W, H, R, us }, (v) => {
        commitGeometry(v.W, v.H, v.R, v.us);
      }),
      composite({ sc, ty, rx, ry, lift }, (v) => {
        const atRestScale = Math.abs(v.sc - 1) < 0.0008 && Math.abs(v.rx) < 0.02 && Math.abs(v.ry) < 0.02;
        if (atRestScale) {
          const iy = Math.abs(v.ty) < 0.1 ? 0 : Math.round(v.ty);
          cardEl.style.transform = iy ? `translateY(${iy}px)` : '';
        } else {
          cardEl.style.transform = `translateY(${v.ty.toFixed(2)}px) perspective(800px) rotateX(${v.rx.toFixed(2)}deg) rotateY(${v.ry.toFixed(2)}deg) scale(${v.sc.toFixed(4)})`;
        }
        const l = clamp(v.lift, 0, 1.2);
        if (isMac && nativeGlass) {
          cardEl.style.boxShadow = '';
        } else {
          cardEl.style.boxShadow = `0 ${4 + 10 * l}px ${18 + 22 * l}px rgba(var(--shadow), calc(var(--shadow-a) * ${0.72 + 0.58 * l})), inset 0 1px 0 var(--edge-in)`;
        }
        if (shrinkPending === 0) void syncGlass();
      }),
      sheen.on((v) => (sheenEl.style.opacity = String(v))),
      composite({ px, py }, (v) => {
        if (!snapping) return;
        setPos(Math.round(v.px), Math.round(v.py));
      }),
    ];

    let disposed = false;
    (async () => {
      glass = await attachGlass(22);
      if (disposed) return;
      nativeGlass = glass.native;
      if (glass.native) {
        if (isMac && cardEl) cardEl.style.boxShadow = '';
        applyFrost();
        glass.setTheme(dark);
        syncGlass();
      } else {
        frostCtl = createFrost((f) => {
          frost = f;
          hasFrost = !!f;
          applyFrost();
        });
      }
      setTimeout(sampleBackdrop, 300);
    })();

    win.scaleFactor().then((v) => (sf = v));
    win.outerPosition().then((p) => { if (!shown) winPos = { x: p.x, y: p.y }; });
    const un1 = win.onScaleChanged(({ payload }) => { sf = payload.scaleFactor; syncGlass(); });
    // 重录生辰时点击组件外的任意位置（窗口失焦）自动回退到主界面
    const unFocus = win.onFocusChanged(({ payload }) => {
      if (!payload && editing && settings.profile && Date.now() - editOpenedAt > 350) {
        cancelEdit();
      }
    });
    const un2 = listen('widget:edit-profile', () => startEdit());
    const un3 = listen('widget:summon', () => summon(settings.profile && !editing ? 6000 : 0, editing));
    const un4 = listen('widget:reset-pos', () => placeDefault());
    const unMenu = listen<boolean>('menu:state', (e) => {
      menuOpen = e.payload;
      if (menuOpen) {
        clearTimeout(summonT);
      } else {
        // 菜单关闭后，根据当前层级决定是否延迟沉底
        if (summoned) {
          clearTimeout(summonT);
          summonT = setTimeout(releaseSummon, 1800);
        } else {
          applyLevel(settings.level);
        }
      }
    });
    const unDetail = listen<boolean>('detail:state', (e) => {
      detailOpen = e.payload;
      if (detailOpen) {
        clearTimeout(summonT);
      } else if (summoned) {
        clearTimeout(summonT);
        summonT = setTimeout(releaseSummon, 1800);
      } else {
        applyLevel(settings.level);
      }
    });
    const unTrayHover = listen<boolean>('tray:hover', (e) => {
      trayHovering = e.payload;
      if (trayHovering && summoned) {
        clearTimeout(summonT);
      } else if (!trayHovering && summoned) {
        clearTimeout(summonT);
        summonT = setTimeout(releaseSummon, 2000);
      }
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && editing && settings.profile) cancelEdit();
    };
    const onMacResize = () => { if (isMac) void syncGlass(); };
    window.addEventListener('keydown', onKey);
    if (isMac) window.addEventListener('resize', onMacResize);
    const lumaTimer = setInterval(() => { if (!dragging) sampleBackdrop(); }, 2500);

    return () => {
      disposed = true;
      clearInterval(lumaTimer);
      window.removeEventListener('keydown', onKey);
      if (isMac) window.removeEventListener('resize', onMacResize);
      offs.forEach((o) => o());
      frostCtl?.destroy();
      un1.then((f) => f());
      unFocus.then((f) => f());
      un2.then((f) => f());
      un3.then((f) => f());
      un4.then((f) => f());
      unMenu.then((f) => f());
      unDetail.then((f) => f());
      unTrayHover.then((f) => f());
    };
  });

  // 层级切换（注意：在菜单里切换为桌面层时，等菜单关闭再沉底；切换为置顶/普通则立即生效）
  $effect(() => {
    const lv = settings.level;
    if (lv !== 'desktop') {
      summoned = false;
      clearTimeout(summonT);
    }
    applyLevel(lv);
  });

  // 外部（菜单滑块）修改缩放，实时平滑响应
  $effect(() => {
    const s = settings.scale;
    if (!wheelScaling && Math.abs(us.target - s) > 0.001) {
      us.to(s, T.layout);
      syncWindow();
      scheduleShrink();
    }
  });

  $effect(() => {
    if (isMac && nativeGlass) glass?.setTheme(dark);
  });

  // 透明留白区域点击穿透：鼠标不在卡片上时忽略鼠标事件（录入生辰或菜单打开时不穿透）
  let ignoring = false;
  const poll = setInterval(async () => {
    if (down || !shown) return;
    const busyForm = mode === 'onboard' || !!document.activeElement?.matches('select,input');
    if (busyForm) {
      if (ignoring) {
        ignoring = false;
        await win.setIgnoreCursorEvents(false).catch(() => {});
      }
      return;
    }
    try {
      const c = await cursorPosition();
      const x0 = winPos.x + M * sf, y0 = winPos.y + M * sf;
      const pad = 6 * sf;
      const inside = c.x >= x0 - pad && c.x <= x0 + W.value * us.value * sf + pad && c.y >= y0 - pad && c.y <= y0 + H.value * us.value * sf + pad;
      if (inside === ignoring) {
        ignoring = !inside;
        await win.setIgnoreCursorEvents(ignoring);
        if (ignoring && hovering) onLeave();
      }
    } catch {}
  }, 90);

  onDestroy(() => {
    stopClock();
    clearInterval(poll);
    clearTimeout(summonT);
    clearTimeout(shrinkT);
  });

  const cIn = springCurve(T.layout);
  function contentIn(_n: Element) {
    return { delay: 50, duration: cIn.duration, css: (t: number) => `opacity:${Math.min(1, t * 1.6)}` };
  }
  function contentOut(_n: Element) {
    return { duration: 140, css: (t: number) => `opacity:${t * t}` };
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="theme root" class:dark class:mac-glass={isMac && nativeGlass} style={veilStyle} onpointerdown={onRootDown}>
  <div class="stage" bind:this={stageEl} style="left:{M}px;top:{M}px">
    <div class="zoom-box" bind:this={zoomEl}>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="card glass"
      class:solid={!nativeGlass && !hasFrost}
      bind:this={cardEl}
      onpointerdown={onDown}
      onpointermove={onMove}
      onpointerup={onUp}
      onpointercancel={onUp}
      onpointerenter={onEnter}
      onpointerleave={onLeave}
      oncontextmenu={onMenu}
      onwheel={onWheel}
    >
      <div class="frost" bind:this={frostEl}></div>
      <div class="tint"></div>
      <div class="sheen" bind:this={sheenEl}></div>
      <div class="slot">
        {#key mode}
          <div class="content" use:measure in:contentIn out:contentOut>
            {#if mode === 'onboard'}
              <Onboarding onfinish={onFinish} oncancel={settings.profile ? cancelEdit : undefined} initial={settings.profile} />
            {:else if sum && mode === 'card'}
              <CardFour {tp} rel={sum.rel} {me} level={sum.level} god={sum.god} keyRel={sum.key} {lunar}
                line={settings.line} lit={settings.lit} trad={settings.trad} {dark} />
            {:else if sum && mode === 'capsule'}
              <Capsule {tp} rel={sum.rel} {me} level={sum.level} lit={settings.lit} trad={settings.trad} {dark} />
            {:else if sum && mode === 'mini'}
              <MiniDay {tp} rel={sum.rel} {me} level={sum.level} god={sum.god} lit={settings.lit} trad={settings.trad} {dark} />
            {/if}
          </div>
        {/key}
      </div>
    </div>
    </div>
  </div>
</div>

<style>
  .root { position: fixed; inset: 0; }
  .stage { position: absolute; transform-origin: 0 0; }
  .card { touch-action: none; }
  .slot { display: grid; }
  .content { grid-area: 1 / 1; width: max-content; height: max-content; transform-origin: 0 0; }
</style>
