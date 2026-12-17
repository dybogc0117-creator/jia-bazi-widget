<script lang="ts">
  import { onMount } from 'svelte';
  import { version } from '../../package.json';
  import { getCurrentWindow, LogicalSize, PhysicalPosition, availableMonitors, type Monitor } from '@tauri-apps/api/window';
  import { emit, listen } from '@tauri-apps/api/event';
  import { invoke } from '@tauri-apps/api/core';
  import { enable as autoOn, disable as autoOff, isEnabled as autoIs } from '@tauri-apps/plugin-autostart';
  import { settings, natal, update, isDark, watchTime, type Layout, type ThemeMode } from '../lib/settings.svelte';
  import { Spring, T, composite, clamp } from '../lib/spring';
  import { attachGlass, isMac, type GlassHandle } from '../lib/glass';
  import { createFrost, frostStyle, type FrostLayer } from '../lib/frost';
  import { press } from '../lib/actions';
  import { pillarsAt, summarize, charRel, elemOf, LEVELS, type Pillar } from '../lib/bazi';
  import { tr } from '../lib/i18n';

  const win = getCurrentWindow();
  const PAD = 24;
  const MAIN_W = 208;
  const TRAY_W = 216;
  const ABOUT_W = 244;
  const SUB_W = 274;
  const GAP = 10;
  const CARD_WIN_W = PAD * 2 + MAIN_W + GAP + SUB_W;
  const CARD_WIN_H = 440;
  const TRAY_WIN_W = PAD * 2 + ABOUT_W;
  const TRAY_WIN_H = 340;

  type Kind = 'card' | 'tray' | 'about';
  type SubKey = 'look' | 'theme' | 'win' | null;

  let kind = $state<Kind>('card');
  let now = $state(new Date());
  let bgLuma = $state<number | null>(null);
  let hasProfile = $state(true);
  let autostart = $state(false);
  let activeSub = $state<SubKey>(null);
  let subSide = $state<'right' | 'left'>('right');
  let mainTop = $state(PAD);
  let anchorBottom = $state(false);

  const dark = $derived(isDark(now, bgLuma));
  const trad = $derived(settings.trad);

  // 实时排盘：缩略图动态映射今天的八字与吉/平/静状态
  const tp = $derived<Pillar[]>(pillarsAt(now));
  const sum = $derived(natal.chart && natal.xy && summarize(tp, natal.chart, natal.xy, settings.extRel));
  const level = $derived(sum?.level ?? LEVELS[1]);

  const COL_L = ['#187a40', '#cf3025', '#8a5b20', '#b37c0a', '#1f60ba'];
  const COL_D = ['#62db92', '#ff7164', '#ebb57a', '#ffd46e', '#72b8ff'];
  function thumbColor(c: string, isDarkThumb: boolean, key?: string) {
    if (key && settings.lit && sum) {
      const r = charRel(sum.rel, key);
      if (!r.he && !r.ch && !r.xh) return isDarkThumb ? 'rgba(235,238,250,.28)' : 'rgba(24,25,34,.25)';
    }
    return (isDarkThumb ? COL_D : COL_L)[elemOf(c)];
  }

  const veilStyle = $derived.by(() => {
    const l = bgLuma ?? 0.55;
    if (dark) {
      const v = clamp(0.68 + l * 0.10, 0.68, 0.78);
      return `--veil:${v.toFixed(2)}`;
    }
    const v = clamp(0.76 - l * 0.08, 0.66, 0.76);
    const edge = l > 0.74 ? 'rgba(20, 24, 40, .12)' : 'rgba(255, 255, 255, .82)';
    return `--veil:${v.toFixed(2)};--edge-dyn:${edge}`;
  });

  // ---------------- 弹簧 ----------------
  const mSc = new Spring(0.93, T.window);
  const mOp = new Spring(0, T.window);
  const mTy = new Spring(-6, T.window);

  const sSc = new Spring(0.95, T.window);
  const sOp = new Spring(0, T.window);
  const sTx = new Spring(0, T.window);

  let mainEl: HTMLDivElement;
  let subEl: HTMLDivElement;
  let glass: GlassHandle | null = null;
  let nativeGlass = $state(false);
  let frost = $state.raw<FrostLayer>(null);
  let frostCtl: ReturnType<typeof createFrost> | null = null;
  let mainHeight = $state(0);
  let subHeight = $state(0);
  let open = false;
  let closedAt = 0;
  let winPos = { x: 0, y: 0 };

  function syncMainGlass() {
    if (!glass?.native || !mainEl) return;
    const o = clamp(mOp.value, 0, 1);
    if (o < 0.01) glass.hide('main');
    else glass.sync(mainEl, 18 * mSc.value, o, 'main');
  }
  function syncSubGlass() {
    if (!glass?.native) return;
    const o = clamp(sOp.value, 0, 1);
    if (kind !== 'card' || !activeSub || !subEl || o < 0.01) glass.hide('sub');
    else glass.sync(subEl, 18 * sSc.value, o, 'sub');
  }

  async function workAreaOf(x: number, y: number) {
    const mons: Monitor[] = await availableMonitors();
    const m =
      mons.find(
        (m) =>
          x >= m.position.x &&
          x < m.position.x + m.size.width &&
          y >= m.position.y &&
          y < m.position.y + m.size.height,
      ) ?? mons[0];
    const wa = (m as any).workArea ?? { position: m.position, size: m.size };
    return { x: wa.position.x, y: wa.position.y, w: wa.size.width, h: wa.size.height };
  }

  async function openCardMenu(p: { x: number; y: number; hasProfile: boolean }) {
    now = new Date();
    kind = 'card';
    anchorBottom = false;
    hasProfile = p.hasProfile;
    activeSub = null;
    autostart = await autoIs().catch(() => false);

    const sf = await win.scaleFactor();
    const wa = await workAreaOf(p.x, p.y);
    await win.setSize(new LogicalSize(CARD_WIN_W, CARD_WIN_H));

    const spaceRight = (wa.x + wa.w - p.x) / sf;
    const spaceLeft = (p.x - wa.x) / sf;
    subSide = spaceRight >= MAIN_W + GAP + SUB_W + 12 || spaceRight >= spaceLeft ? 'right' : 'left';

    const mainLocalX = subSide === 'right' ? PAD : PAD + SUB_W + GAP;
    const desiredWinX = subSide === 'right' ? p.x - mainLocalX * sf : p.x - (mainLocalX + MAIN_W) * sf;
    const desiredWinY = p.y - PAD * sf;

    const minX = wa.x - PAD * sf + 8 * sf;
    const maxX = wa.x + wa.w - (CARD_WIN_W - PAD) * sf - 8 * sf;
    const minY = wa.y - PAD * sf + 8 * sf;
    const maxY = wa.y + wa.h - (CARD_WIN_H - PAD) * sf - 8 * sf;

    const wx = Math.round(clamp(desiredWinX, minX, Math.max(minX, maxX)));
    const wy = Math.round(clamp(desiredWinY, minY, Math.max(minY, maxY)));
    winPos = { x: wx, y: wy };
    mainTop = Math.round(clamp((p.y - wy) / sf, PAD, CARD_WIN_H - PAD - 220));

    await win.setPosition(new PhysicalPosition(wx, wy));
    frostCtl?.setPos(wx, wy);

    mSc.set(0.93);
    mOp.set(0);
    mTy.set(-6);
    sOp.set(0);
    sSc.set(0.95);
    glass?.hide('sub');

    await win.show();
    await win.setFocus();
    open = true;
    await emit('menu:state', true);

    mSc.to(1, T.window);
    mOp.to(1, T.window);
    mTy.to(0, T.window);

    setTimeout(async () => {
      const l = await glass?.sampleLuma(winPos.x, winPos.y, mainEl);
      if (l !== null && l !== undefined) bgLuma = l;
    }, 100);
  }

  /** 托盘右键：单层磨砂菜单，紧贴任务栏上方弹起 */
  async function openTrayMenu(p: { x: number; y: number }) {
    now = new Date();
    kind = 'tray';
    anchorBottom = true;
    activeSub = null;
    glass?.hide('sub');

    const sf = await win.scaleFactor();
    const wa = await workAreaOf(p.x, p.y);
    await win.setSize(new LogicalSize(TRAY_WIN_W, TRAY_WIN_H));

    // 右对齐点击位置（任务栏在右下角时自然贴齐屏幕右边），底部紧贴工作区下沿（任务栏正上方）
    const rightEdge = wa.x + wa.w - 8 * sf;
    const leftEdge = wa.x + 8 * sf;
    const cardRight = clamp(p.x + 28 * sf, leftEdge + ABOUT_W * sf, rightEdge);
    const wx = Math.round(cardRight - (TRAY_WIN_W - PAD) * sf);
    const wy = Math.round(wa.y + wa.h - (TRAY_WIN_H - PAD) * sf - 8 * sf);
    winPos = { x: wx, y: wy };

    await win.setPosition(new PhysicalPosition(wx, wy));
    frostCtl?.setPos(wx, wy);

    mSc.set(0.94);
    mOp.set(0);
    mTy.set(10);

    await win.show();
    await win.setFocus();
    open = true;
    await emit('menu:state', true);

    mSc.to(1, T.window);
    mOp.to(1, T.window);
    mTy.to(0, T.window);

    setTimeout(async () => {
      const l = await glass?.sampleLuma(winPos.x, winPos.y, mainEl);
      if (l !== null && l !== undefined) bgLuma = l;
    }, 100);
  }

  async function close() {
    if (!open) return;
    open = false;
    closedAt = Date.now();
    clearTimeout(hoverT);
    await Promise.all([
      mSc.to(0.95, T.dismiss),
      mOp.to(0, T.dismiss),
      mTy.to(anchorBottom ? 6 : -4, T.dismiss),
      sOp.to(0, T.dismiss),
    ]);
    if (!open) {
      activeSub = null;
      glass?.hide('main');
      glass?.hide('sub');
      await win.hide();
      await emit('menu:state', false);
    }
  }

  let hoverT: ReturnType<typeof setTimeout> | undefined;
  function showSub(k: SubKey, immediate = false) {
    if (kind !== 'card') return;
    clearTimeout(hoverT);
    const apply = () => {
      if (activeSub === k) return;
      const wasClosed = activeSub === null;
      activeSub = k;
      if (!k) {
        sOp.to(0, T.dismiss);
        sSc.to(0.96, T.dismiss);
        return;
      }
      queueMicrotask(() => {
        if (wasClosed) {
          sOp.set(0);
          sSc.set(0.95);
          sTx.set(subSide === 'right' ? -10 : 10);
        } else {
          sTx.set(subSide === 'right' ? -4 : 4);
        }
        sOp.to(1, T.window);
        sSc.to(1, T.window);
        sTx.to(0, T.window);
        syncSubGlass();
      });
    };
    if (immediate) apply();
    else hoverT = setTimeout(apply, 55);
  }

  function observeMain(node: HTMLElement) {
    const ro = new ResizeObserver(() => syncMainGlass());
    ro.observe(node);
    return { destroy() { ro.disconnect(); } };
  }
  function observeSub(node: HTMLElement) {
    const ro = new ResizeObserver(() => syncSubGlass());
    ro.observe(node);
    return { destroy() { ro.disconnect(); } };
  }

  onMount(() => {
    const offs = [
      composite({ mSc, mOp, mTy }, (v) => {
        if (!mainEl) return;
        const settled = Math.abs(v.mSc - 1) < 0.0008 && Math.abs(v.mTy) < 0.1;
        mainEl.style.transform = settled ? '' : `translateY(${v.mTy.toFixed(2)}px) scale(${v.mSc.toFixed(4)})`;
        mainEl.style.opacity = String(clamp(v.mOp, 0, 1));
        syncMainGlass();
      }),
      composite({ sSc, sOp, sTx }, (v) => {
        if (!subEl) return;
        const settled = Math.abs(v.sSc - 1) < 0.0008 && Math.abs(v.sTx) < 0.1;
        subEl.style.transform = settled ? '' : `translateX(${v.sTx.toFixed(2)}px) scale(${v.sSc.toFixed(4)})`;
        subEl.style.opacity = String(clamp(v.sOp, 0, 1));
        syncSubGlass();
      }),
    ];
    let disposed = false;
    (async () => {
      glass = await attachGlass(24);
      if (disposed) return;
      nativeGlass = glass.native;
      if (nativeGlass) {
        glass.setTheme(dark);
      } else {
        frostCtl = createFrost((f) => {
          frost = f;
          if (open) glass?.sampleLuma(winPos.x, winPos.y, mainEl).then(l => { if (l !== null) bgLuma = l; });
        });
      }
    })();

    const stopClock = watchTime(t => { if (open) now = t; });
    const u1 = listen<{ x: number; y: number; hasProfile: boolean }>('menu:open', (e) => {
      if (Date.now() - closedAt > 100) openCardMenu(e.payload);
    });
    const uTray = listen<{ x: number; y: number }>('menu:open-tray', (e) => {
      if (Date.now() - closedAt > 100) openTrayMenu(e.payload);
    });
    const u2 = win.onFocusChanged(({ payload }) => {
      if (!payload && open) close();
    });
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (kind === 'about') switchKind('tray');
        else close();
      }
    };
    window.addEventListener('keydown', key);
    return () => {
      disposed = true;
      stopClock();
      frostCtl?.destroy();
      offs.forEach((o) => o());
      u1.then((f) => f());
      uTray.then((f) => f());
      u2.then((f) => f());
      window.removeEventListener('keydown', key);
    };
  });

  function switchKind(next: Kind) {
    kind = next;
    mSc.set(0.97);
    mSc.to(1, T.window);
    queueMicrotask(syncMainGlass);
  }

  // 操作
  const setLayout = (layout: Layout) => update({ layout });
  const setTheme = (theme: ThemeMode) => update({ theme });
  const setLevel = (level: 'desktop' | 'normal' | 'top') => update({ level });
  const setScale = (pct: number) => update({ scale: +(pct / 100).toFixed(3) });
  async function toggleAutostart() {
    const next = !autostart;
    try {
      if (next) await autoOn();
      else await autoOff();
      autostart = next;
    } catch {}
  }
  async function traySummon() {
    await close();
    await invoke('widget_summon');
  }
  async function trayHide() {
    await close();
    await invoke('widget_hide');
  }
  async function trayReset() {
    await close();
    await invoke('widget_reset_pos');
  }
  async function editProfile() {
    await close();
    await invoke('widget_summon');
    await emit('widget:edit-profile');
  }
  async function quit() {
    await invoke('quit_app');
  }
  function onBackdrop(e: PointerEvent) {
    if (e.target === e.currentTarget) close();
  }

  const layLabel = $derived({ card: '四柱卡', capsule: '胶囊', mini: '日柱' }[settings.layout]);
  const themeLabel = $derived({ light: '浅色', dark: '深色', auto: '22:00', adaptive: '随背景' }[settings.theme]);
  const levelLabel = $derived({ desktop: '桌面层', normal: '普通', top: '置顶' }[settings.level]);
  const scalePct = $derived(Math.round((settings.scale || 1) * 100));

  const mainPosStyle = $derived.by(() => {
    if (kind === 'card') {
      const left = subSide === 'right' ? PAD : PAD + SUB_W + GAP;
      return `left:${left}px;top:${mainTop}px;width:${MAIN_W}px;transform-origin:${subSide === 'right' ? '0 0' : '100% 0'}`;
    }
    const w = kind === 'about' ? ABOUT_W : TRAY_W;
    return `right:${PAD}px;bottom:${PAD}px;width:${w}px;transform-origin:100% 100%`;
  });
  const mainLeft = $derived(kind === 'card' ? (subSide === 'right' ? PAD : PAD + SUB_W + GAP)
    : TRAY_WIN_W - PAD - (kind === 'about' ? ABOUT_W : TRAY_W));
  $effect(() => {
    if (isMac && nativeGlass) glass?.setTheme(dark);
  });

  const subTop = $derived(Math.min(mainTop, Math.max(PAD, CARD_WIN_H - PAD - subHeight)));
  const subLeft = $derived(subSide === 'right' ? PAD + MAIN_W + GAP : PAD);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="theme root" class:dark class:mac-glass={isMac && nativeGlass} style={veilStyle} onpointerdown={onBackdrop}>
  <!-- 主磨砂面板（卡片右键一级菜单 / 托盘右键菜单 / 关于甲） -->
  <div
    class="panel glass"
    class:solid={!nativeGlass && !frost}
    bind:this={mainEl}
    bind:offsetHeight={mainHeight}
    use:observeMain
    style={mainPosStyle}
  >
    <div class="frost" style={frostStyle(frost, mainLeft, kind === 'card' ? mainTop : TRAY_WIN_H - PAD - mainHeight)}></div>
    <div class="tint"></div>

    {#if kind === 'card'}
      <div class="mwrap">
        {#if hasProfile}
          <button
            class="mrow"
            class:active={activeSub === 'look'}
            use:press={{ depth: 0.98 }}
            onpointerenter={() => showSub('look')}
            onclick={() => showSub('look', true)}
          >
            <span class="ic">▦</span>
            <span>{tr('外观与排版', trad)}</span>
            <span class="val">{tr(layLabel, trad)}</span>
            <span class="arr">›</span>
          </button>

          <button
            class="mrow"
            class:active={activeSub === 'theme'}
            use:press={{ depth: 0.98 }}
            onpointerenter={() => showSub('theme')}
            onclick={() => showSub('theme', true)}
          >
            <span class="ic">◐</span>
            <span>{tr('主题', trad)}</span>
            <span class="val">{tr(themeLabel, trad)}</span>
            <span class="arr">›</span>
          </button>

          <button
            class="mrow"
            class:active={activeSub === 'win'}
            use:press={{ depth: 0.98 }}
            onpointerenter={() => showSub('win')}
            onclick={() => showSub('win', true)}
          >
            <span class="ic">⊞</span>
            <span>{tr('窗口与系统', trad)}</span>
            <span class="val">{tr(levelLabel, trad)}</span>
            <span class="arr">›</span>
          </button>

          <div class="sep"></div>

          <button
            class="mrow"
            use:press={{ depth: 0.98 }}
            onpointerenter={() => showSub(null)}
            onclick={editProfile}
          >
            <span class="ic">✎</span>
            <span>{tr('重新录入生辰…', trad)}</span>
          </button>
        {/if}

        <button
          class="mrow danger"
          use:press={{ depth: 0.98 }}
          onpointerenter={() => showSub(null)}
          onclick={quit}
        >
          <span class="ic">⏻</span>
          <span>{tr('退出', trad)}</span>
        </button>
      </div>

    {:else if kind === 'tray'}
      <div class="mwrap">
        <button class="mrow" use:press={{ depth: 0.98 }} onclick={traySummon}>
          <span class="ic">▲</span>
          <span>{tr('显示小卡片（置前）', trad)}</span>
        </button>
        <button class="mrow" use:press={{ depth: 0.98 }} onclick={trayHide}>
          <span class="ic">−</span>
          <span>{tr('隐藏小卡片', trad)}</span>
        </button>
        <button class="mrow" use:press={{ depth: 0.98 }} onclick={trayReset}>
          <span class="ic">⌖</span>
          <span>{tr('重置位置到右上角', trad)}</span>
        </button>

        <div class="sep"></div>

        <button class="mrow" use:press={{ depth: 0.98 }} onclick={editProfile}>
          <span class="ic">✎</span>
          <span>{tr('重新录入生辰…', trad)}</span>
        </button>
        <button class="mrow" use:press={{ depth: 0.98 }} onclick={() => switchKind('about')}>
          <span class="ic hz jia-ic">甲</span>
          <span>{tr('关于甲', trad)}</span>
          <span class="arr" style="margin-left:auto">›</span>
        </button>

        <div class="sep"></div>

        <button class="mrow danger" use:press={{ depth: 0.98 }} onclick={quit}>
          <span class="ic">⏻</span>
          <span>{tr('退出', trad)}</span>
        </button>
      </div>

    {:else}
      <!-- 关于甲：克制、安静的署名页 -->
      <div class="about">
        <button class="aback" use:press={{ depth: 0.92 }} onclick={() => switchKind('tray')} title="返回">←</button>
        <div class="emblem hz">甲</div>
        <div class="atitle">甲 · {tr('八字小组件', trad)}</div>
        <div class="aver sub">v{version} · {tr('十干之首，观日之象', trad)}</div>
        <div class="sep big"></div>
        <div class="credit">
          <div class="by">Designed &amp; Created by <b>diony</b> · 小狄</div>
          <div class="copy sub">© 2026 diony. All rights reserved.</div>
        </div>
      </div>
    {/if}
  </div>

  <!-- 二级可视化磨砂浮层（仅卡片右键菜单使用） -->
  <div
    class="panel glass subpanel"
    class:solid={!nativeGlass && !frost}
    class:hidden={kind !== 'card' || !activeSub}
    bind:this={subEl}
    bind:offsetHeight={subHeight}
    use:observeSub
    style="left:{subLeft}px;top:{subTop}px;width:{SUB_W}px;transform-origin:{subSide === 'right' ? '0 24px' : '100% 24px'}"
    onpointerenter={() => clearTimeout(hoverT)}
  >
    <div class="frost" style={frostStyle(frost, subLeft, subTop)}></div>
    <div class="tint"></div>
    <div class="swrap">
      {#if kind === 'card' && activeSub === 'look'}
        <div class="stitle sub">{tr('卡片布局', trad)}</div>
        <div class="grid3">
          <button class="thumb" class:on={settings.layout === 'card'} use:press={{ depth: 0.96 }} onclick={() => setLayout('card')}>
            <div class="box">
              <div class="mini-card" class:md={dark}>
                <div class="hz mg4">
                  {#each tp as p, i}
                    <span style="color:{thumbColor(p[0], dark, 't-g-' + i)}">{p[0]}</span>
                  {/each}
                  {#each tp as p, i}
                    <span style="color:{thumbColor(p[1], dark, 't-z-' + i)}">{p[1]}</span>
                  {/each}
                </div>
                {#if settings.line}
                  <div class="mline">
                    <span class="mdot" style="background:{level.c}"></span>
                    <span class="mbar"></span>
                  </div>
                {/if}
              </div>
            </div>
            <span class="nm">{tr('四柱卡', trad)}</span>
          </button>

          <button class="thumb" class:on={settings.layout === 'capsule'} use:press={{ depth: 0.96 }} onclick={() => setLayout('capsule')}>
            <div class="box">
              <div class="mini-cap" class:md={dark}>
                <span class="hz mc-txt">
                  <span style="color:{thumbColor(tp[0][0], dark, 't-g-0')}">{tp[0][0]}</span><span style="color:{thumbColor(tp[0][1], dark, 't-z-0')}">{tp[0][1]}</span>
                  <span class="sp"></span>
                  <span style="color:{thumbColor(tp[2][0], dark, 't-g-2')}">{tp[2][0]}</span><span style="color:{thumbColor(tp[2][1], dark, 't-z-2')}">{tp[2][1]}</span>
                </span>
                <span class="hz mc-lv" style="background:color-mix(in srgb,{level.c} 22%,transparent);color:{level.c}">{tr(level.w, trad)}</span>
              </div>
            </div>
            <span class="nm">{tr('胶囊条', trad)}</span>
          </button>

          <button class="thumb" class:on={settings.layout === 'mini'} use:press={{ depth: 0.96 }} onclick={() => setLayout('mini')}>
            <div class="box">
              <div class="mini-day" class:md={dark}>
                <div class="hz md-c" style="color:{thumbColor(tp[2][0], dark, 't-g-2')}">{tp[2][0]}</div>
                <div class="hz md-c" style="color:{thumbColor(tp[2][1], dark, 't-z-2')}">{tp[2][1]}</div>
                <div class="mbar short" style="background:{level.c}"></div>
              </div>
            </div>
            <span class="nm">{tr('极简日柱', trad)}</span>
          </button>
        </div>

        <div class="sep big"></div>
        <div class="stitle sub">{tr('显示细节', trad)}</div>
        <div class="toggles">
          <button class="trow" use:press={{ depth: 0.98 }} onclick={() => update({ line: !settings.line })}>
            <div class="tinfo">
              <div class="tname">{tr('一行结论', trad)}</div>
              <div class="tdesc sub">{tr('底栏十神与合冲', trad)}</div>
            </div>
            <span class="tog" class:on={settings.line}></span>
          </button>

          <button class="trow" use:press={{ depth: 0.98 }} onclick={() => update({ lit: !settings.lit })}>
            <div class="tinfo">
              <div class="tname">{tr('冲合点亮', trad)}</div>
              <div class="tdesc sub">{tr('仅点亮与命盘有作用的字', trad)}</div>
            </div>
            <span class="tog" class:on={settings.lit}></span>
          </button>

          <button class="trow" use:press={{ depth: 0.98 }} aria-pressed={settings.extRel} onclick={() => update({ extRel: !settings.extRel })}>
            <div class="tinfo">
              <div class="tname">{tr('刑害三合', trad)}</div>
              <div class="tdesc sub">{tr('合盘展开刑害与三合半合', trad)}</div>
            </div>
            <span class="tog" class:on={settings.extRel}></span>
          </button>

          <button class="trow" use:press={{ depth: 0.98 }} onclick={() => update({ trad: !settings.trad })}>
            <div class="tinfo">
              <div class="tname">繁體文字</div>
              <div class="tdesc sub">{tr('周边标注切换繁體', trad)}</div>
            </div>
            <span class="tog" class:on={settings.trad}></span>
          </button>
        </div>

      {:else if kind === 'card' && activeSub === 'theme'}
        <div class="stitle sub">{tr('玻璃外观', trad)}</div>
        <div class="grid2">
          <button class="thumb" class:on={settings.theme === 'light'} use:press={{ depth: 0.96 }} onclick={() => setTheme('light')}>
            <div class="box wall-l">
              <div class="th-card l">
                <div class="hz th-cols">
                  {#each tp.slice(0, 3) as p}
                    <span><i style="color:{thumbColor(p[0], false)}">{p[0]}</i><i style="color:{thumbColor(p[1], false)}">{p[1]}</i></span>
                  {/each}
                </div>
              </div>
            </div>
            <span class="nm">{tr('浅色玻璃', trad)}</span>
          </button>

          <button class="thumb" class:on={settings.theme === 'dark'} use:press={{ depth: 0.96 }} onclick={() => setTheme('dark')}>
            <div class="box wall-d">
              <div class="th-card d">
                <div class="hz th-cols">
                  {#each tp.slice(0, 3) as p}
                    <span><i style="color:{thumbColor(p[0], true)}">{p[0]}</i><i style="color:{thumbColor(p[1], true)}">{p[1]}</i></span>
                  {/each}
                </div>
              </div>
            </div>
            <span class="nm">{tr('深色玻璃', trad)}</span>
          </button>
        </div>

        <div class="sep big"></div>
        <div class="stitle sub">{tr('自动切换', trad)}</div>
        <div class="grid2">
          <button class="pill" class:on={settings.theme === 'auto'} use:press={{ depth: 0.96 }} onclick={() => setTheme('auto')}>
            ☾ {tr('22:00 昼夜', trad)}
          </button>
          <button class="pill" class:on={settings.theme === 'adaptive'} use:press={{ depth: 0.96 }} onclick={() => setTheme('adaptive')}>
            ◐ {tr('跟随背景明暗', trad)}
          </button>
        </div>
        <div class="note sub">
          {#if settings.theme === 'auto'}
            {tr('22:00–07:00 自动转为深色玻璃，白天保持浅色。', trad)}
          {:else if settings.theme === 'adaptive'}
            {tr('实时感知背后窗口或壁纸亮度，自动切换浅 / 深色。', trad)}
          {:else}
            {tr('已固定当前外观，点上方按钮可恢复自动切换。', trad)}
          {/if}
        </div>

      {:else if kind === 'card' && activeSub === 'win'}
        <div class="stitle sub">{tr('窗口层级', trad)}</div>
        <div class="grid3">
          {#each [['desktop', '桌面层'], ['normal', '普通'], ['top', '置顶']] as [k, n]}
            <button
              class="pill"
              class:on={settings.level === k}
              use:press={{ depth: 0.96 }}
              onclick={() => setLevel(k as 'desktop' | 'normal' | 'top')}
            >{tr(n, trad)}</button>
          {/each}
        </div>

        <div class="sep big"></div>
        <div class="sc-head">
          <span class="stitle sub" style="margin:0">{tr('卡片缩放', trad)}</span>
          <div class="sc-val">
            <span class="num">{scalePct}%</span>
            {#if scalePct !== 100}
              <button class="rst" use:press onclick={() => setScale(100)}>{tr('复原', trad)}</button>
            {/if}
          </div>
        </div>
        <input
          class="rng"
          type="range"
          min="80"
          max="160"
          step="5"
          value={scalePct}
          oninput={(e) => setScale(+e.currentTarget.value)}
        />

        <div class="sep big"></div>
        <button class="trow" use:press={{ depth: 0.98 }} onclick={toggleAutostart}>
          <div class="tinfo">
            <div class="tname">{tr('开机自启', trad)}</div>
            <div class="tdesc sub">{tr('登录桌面时自动显示', trad)}</div>
          </div>
          <span class="tog" class:on={autostart}></span>
        </button>
      {/if}
    </div>
  </div>
</div>

<style>
  .root { position: fixed; inset: 0; }
  .panel {
    position: absolute; border-radius: 18px; opacity: 0;
    box-shadow: 0 14px 38px rgba(var(--shadow), calc(var(--shadow-a) * 1.1)), inset 0 1px 0 var(--edge-in);
  }
  .subpanel.hidden { pointer-events: none; }
  .mwrap { padding: 6px; }
  .swrap { padding: 12px; }

  .mrow {
    display: flex; align-items: center; gap: 8px; width: 100%;
    padding: 7px 10px; border-radius: 10px; font-size: 13px; text-align: left;
  }
  .mrow:hover, .mrow.active { background: var(--tint); }
  .mrow .ic { width: 15px; text-align: center; opacity: .72; font-size: 12px; flex-shrink: 0; }
  .mrow .jia-ic { color: var(--mu); opacity: 1; font-size: 13px; }
  .mrow .val { margin-left: auto; font-size: 11.5px; color: var(--sub); }
  .mrow .arr { font-size: 14px; color: var(--sub); line-height: 1; margin-left: 1px; }
  .mrow.danger:hover { background: rgba(220, 60, 50, .12); color: #d43429; }
  :global(.dark) .mrow.danger:hover { color: #ff7b70; }

  /* 关于甲 */
  .about { position: relative; padding: 18px 18px 16px; text-align: center; }
  .aback {
    position: absolute; top: 10px; left: 10px; z-index: 2; width: 28px; height: 28px; border-radius: 50%;
    display: inline-flex; align-items: center; justify-content: center; font-size: 14px; color: var(--sub);
  }
  .aback:hover { background: var(--tint); color: var(--ink); }
  .emblem {
    display: inline-block; pointer-events: none;
    font-size: 46px; line-height: 1.05; margin-top: 2px;
    background: linear-gradient(160deg, #35c470 0%, #1b8e4c 52%, #0f6032 100%);
    -webkit-background-clip: text; background-clip: text; color: transparent;
    filter: drop-shadow(0 3px 6px rgba(10, 66, 34, .28));
  }
  :global(.dark) .emblem {
    background: linear-gradient(160deg, #74ebb0 0%, #37c876 55%, #1d914f 100%);
    -webkit-background-clip: text; background-clip: text;
    filter: drop-shadow(0 3px 10px rgba(55, 200, 118, .28));
  }
  .atitle { font-size: 14px; font-weight: 600; margin-top: 6px; }
  .aver { font-size: 11.5px; margin-top: 3px; }
  .credit { text-align: center; }
  .by { font-size: 11.5px; color: var(--ink); opacity: .82; letter-spacing: .2px; }
  .by b { font-weight: 600; }
  .copy { font-size: 10.5px; margin-top: 3px; opacity: .78; }

  .sep { height: 1px; background: var(--line); margin: 5px 8px; }
  .sep.big { margin: 11px 2px; }
  .stitle { font-size: 11.5px; font-weight: 500; margin-bottom: 8px; }

  .grid3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; }
  .grid2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }

  .thumb {
    display: flex; flex-direction: column; align-items: center; gap: 5px;
    padding: 6px; border-radius: 12px; background: var(--tint); border: 1.5px solid transparent;
  }
  .thumb:hover { background: color-mix(in srgb, var(--acc) 9%, var(--tint)); }
  .thumb.on { border-color: var(--acc); background: color-mix(in srgb, var(--acc) 12%, transparent); }
  .box {
    width: 100%; height: 48px; border-radius: 8px;
    display: flex; align-items: center; justify-content: center; overflow: hidden;
  }
  .nm { font-size: 11.5px; font-weight: 500; }

  .mini-card {
    width: 58px; padding: 5px 6px; border-radius: 8px;
    background: linear-gradient(145deg, #fff, #edf1fa); border: 1px solid rgba(24, 25, 34, .10);
    box-shadow: 0 2px 8px rgba(0, 0, 0, .09);
  }
  .mini-card.md { background: linear-gradient(145deg, #25293e, #151826); border-color: rgba(255, 255, 255, .16); }
  .mg4 { display: grid; grid-template-columns: repeat(4, 1fr); font-size: 8.5px; line-height: 1.22; text-align: center; }
  .mline { display: flex; align-items: center; gap: 3px; margin-top: 3px; padding-top: 3px; border-top: 1px solid rgba(120, 125, 145, .18); }
  .mdot { width: 3.5px; height: 3.5px; border-radius: 50%; flex-shrink: 0; }
  .mbar { height: 2.5px; width: 24px; border-radius: 2px; background: rgba(120, 125, 145, .36); }
  .mbar.short { width: 15px; margin: 2px auto 0; }

  .mini-cap {
    padding: 3px 4px 3px 6px; border-radius: 999px;
    background: linear-gradient(145deg, #fff, #edf1fa); border: 1px solid rgba(24, 25, 34, .10);
    box-shadow: 0 2px 8px rgba(0, 0, 0, .09); display: flex; align-items: center; gap: 3px; white-space: nowrap;
  }
  .mini-cap.md { background: linear-gradient(145deg, #25293e, #151826); border-color: rgba(255, 255, 255, .16); }
  .mc-txt { font-size: 7px; display: inline-flex; align-items: center; }
  .mc-txt .sp { width: 3px; display: inline-block; }
  .mc-lv { width: 11px; height: 11px; border-radius: 50%; font-size: 6.5px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }

  .mini-day {
    width: 30px; padding: 4px 0 3px; border-radius: 9px; text-align: center;
    background: linear-gradient(145deg, #fff, #edf1fa); border: 1px solid rgba(24, 25, 34, .10);
    box-shadow: 0 2px 8px rgba(0, 0, 0, .09);
  }
  .mini-day.md { background: linear-gradient(145deg, #25293e, #151826); border-color: rgba(255, 255, 255, .16); }
  .md-c { font-size: 11px; line-height: 1.08; }

  .wall-l { background: linear-gradient(135deg, #b8dcff, #ffe0d6 62%, #cef0e6); }
  .wall-d { background: linear-gradient(135deg, #1b2448, #0f1b2d); }
  .th-card { padding: 4px 8px; border-radius: 8px; box-shadow: 0 3px 10px rgba(0, 0, 0, .14); }
  .th-card.l { background: rgba(255, 255, 255, .72); border: 1px solid rgba(255, 255, 255, .9); }
  .th-card.d { background: rgba(18, 20, 32, .72); border: 1px solid rgba(255, 255, 255, .18); }
  .th-cols { display: flex; gap: 5px; font-size: 9.5px; line-height: 1.15; }
  .th-cols span { display: flex; flex-direction: column; align-items: center; }
  .th-cols i { font-style: normal; }

  .toggles { display: grid; gap: 2px; }
  .trow { display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 6px; border-radius: 10px; text-align: left; }
  .trow:hover { background: var(--tint); }
  .tinfo { flex: 1; min-width: 0; }
  .tname { font-size: 12.5px; }
  .tdesc { font-size: 11px; margin-top: 1px; }
  .tog {
    width: 32px; height: 18px; border-radius: 999px; background: rgba(120, 125, 145, .30);
    position: relative; flex-shrink: 0; transition: background .22s;
  }
  .tog::after {
    content: ""; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%;
    background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, .22);
    transition: transform .24s cubic-bezier(.34, 1.4, .64, 1);
  }
  .tog.on { background: var(--acc); }
  .tog.on::after { transform: translateX(14px); }

  .pill {
    padding: 6px 8px; border-radius: 9px; font-size: 11.5px; background: var(--tint);
    border: 1px solid transparent; color: var(--sub); text-align: center;
  }
  .pill:hover { color: var(--ink); }
  .pill.on { background: color-mix(in srgb, var(--acc) 16%, transparent); border-color: color-mix(in srgb, var(--acc) 45%, transparent); color: var(--ink); font-weight: 500; }

  .note { font-size: 11px; line-height: 1.55; margin-top: 8px; }
  .sc-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
  .sc-val { display: flex; align-items: center; gap: 8px; font-size: 12px; }
  .num { font-variant-numeric: tabular-nums; font-weight: 500; }
  .rst { font-size: 11px; color: var(--acc); }
  .rng { width: 100%; accent-color: var(--acc); height: 4px; cursor: pointer; }
</style>
