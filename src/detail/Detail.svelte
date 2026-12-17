<script lang="ts">
  import { onMount } from 'svelte';
  import { getCurrentWindow, LogicalSize, PhysicalPosition, availableMonitors, type Monitor } from '@tauri-apps/api/window';
  import { emit, listen } from '@tauri-apps/api/event';
  import { settings, natal, isDark, watchTime } from '../lib/settings.svelte';
  import { Spring, T, composite, springCurve, clamp } from '../lib/spring';
  import { attachGlass, isMac, type GlassHandle } from '../lib/glass';
  import { createFrost, frostStyle, type FrostLayer } from '../lib/frost';
  import { baziDateKey } from '../lib/bazi';
  import { tr } from '../lib/i18n';
  import Segmented from '../components/Segmented.svelte';
  import TabHepan from './TabHepan.svelte';
  import TabCalendar from './TabCalendar.svelte';
  import TabMing from './TabMing.svelte';

  const win = getCurrentWindow();
  const PAD = 30;
  const CW = 360;

  let now = $state(new Date());
  let bgLuma = $state<number | null>(null);
  const dark = $derived(isDark(now, bgLuma));
  const chart = $derived(natal.chart);
  const xy = $derived(natal.xy);

  const veilStyle = $derived.by(() => {
    const l = bgLuma ?? 0.55;
    if (dark) {
      const v = clamp(0.68 + l * 0.10, 0.68, 0.78);
      return `--veil:${v.toFixed(2)}`;
    }
    const v = clamp(0.74 - l * 0.08, 0.66, 0.74);
    const edge = l > 0.74 ? 'rgba(20, 24, 40, .12)' : 'rgba(255, 255, 255, .78)';
    return `--veil:${v.toFixed(2)};--edge-dyn:${edge}`;
  });

  // 详情状态
  const TABS = ['hepan', 'cal', 'ming'];
  let tab = $state('hepan');
  let dir = $state(1);
  const todayKey = $derived(baziDateKey(now));
  let selected = $state<string | null>(null);
  const dateKey = $derived(selected ?? todayKey);
  const selectDate = (key: string) => { selected = key === todayKey ? null : key; };
  function setTab(t: string) {
    if (t === tab) return;
    dir = TABS.indexOf(t) > TABS.indexOf(tab) ? 1 : -1;
    tab = t;
  }

  // ---------------- 打开 / 关闭 ----------------
  let cardEl: HTMLDivElement;
  let frostEl: HTMLDivElement;
  let bodyEl: HTMLDivElement;
  const sc = new Spring(0.94, T.window);
  const op = new Spring(0, T.window);
  const tx = new Spring(0, T.window);
  const ty = new Spring(0, T.window);
  const bh = new Spring(400, { ...T.layout, restDelta: 0.2 });
  let open = false;
  let closedAt = 0;
  let pinned = false;
  let winPos = { x: 0, y: 0 };
  let glass: GlassHandle | null = null;
  let nativeGlass = $state(false);
  let frost: FrostLayer = null;
  let hasFrost = $state(false);
  let frostCtl: ReturnType<typeof createFrost> | null = null;

  function syncGlass() {
    if (!glass?.native || !cardEl) return;
    const o = clamp(op.value, 0, 1);
    if (o < 0.01) glass.hide();
    else glass.sync(cardEl, 28 * sc.value, o);
  }

  async function workAreaOf(x: number, y: number) {
    const mons: Monitor[] = await availableMonitors();
    const m = mons.find((m) => x >= m.position.x && x < m.position.x + m.size.width && y >= m.position.y && y < m.position.y + m.size.height) ?? mons[0];
    const wa = (m as any).workArea ?? { position: m.position, size: m.size };
    return { x: wa.position.x, y: wa.position.y, w: wa.size.width, h: wa.size.height };
  }

  async function openAt(a: { x: number; y: number; w: number; h: number }) {
    const sf = await win.scaleFactor();
    const wa = await workAreaOf(a.x + a.w / 2, a.y + a.h / 2);
    const winH = Math.min(960, Math.floor(wa.h / sf));
    await win.setSize(new LogicalSize(CW + PAD * 2, winH));
    const estH = Math.min(Math.max(cardEl.offsetHeight, 700), winH - PAD * 2) * sf;
    const cw = CW * sf, pad = PAD * sf, gap = 10 * sf;
    let side: 'right' | 'left' | 'below' = 'right';
    let cx = a.x + a.w + gap;
    if (cx + cw > wa.x + wa.w - 8 * sf) { side = 'left'; cx = a.x - gap - cw; }
    if (cx < wa.x + 8 * sf) { side = 'below'; cx = clamp(a.x + a.w / 2 - cw / 2, wa.x + 8 * sf, wa.x + wa.w - cw - 8 * sf); }
    let cy = side === 'below' ? a.y + a.h + gap : a.y;
    cy = clamp(cy, wa.y + 8 * sf, Math.max(wa.y + 8 * sf, wa.y + wa.h - estH - 8 * sf));
    const x = Math.round(cx - pad), y = Math.round(cy - pad);
    // 展开神煞或多行关系时保留页签，仅在可用空间不足时滚动正文。
    const visibleH = Math.min(winH - PAD * 2, (wa.y + wa.h - cy) / sf - 8);
    bodyEl.style.setProperty('--pane-limit', `${Math.floor(visibleH - bodyEl.offsetTop - 2)}px`);
    winPos = { x, y };
    await win.setPosition(new PhysicalPosition(x, y));
    frostCtl?.setPos(x, y);

    const oy = (a.y + a.h / 2 - cy) / sf, ox = (a.x + a.w / 2 - cx) / sf;
    cardEl.style.transformOrigin =
      side === 'right' ? `0px ${clamp(oy, 0, 600)}px` : side === 'left' ? `${CW}px ${clamp(oy, 0, 600)}px` : `${clamp(ox, 0, CW)}px 0px`;
    sc.set(0.94); op.set(0);
    tx.set(side === 'right' ? -12 : side === 'left' ? 12 : 0);
    ty.set(side === 'below' ? -12 : 0);

    now = new Date();
    await win.show();
    await win.setFocus();
    open = true;
    await emit('detail:state', true);
    sc.to(1, T.window); op.to(1, T.window); tx.to(0, T.window); ty.to(0, T.window);
    stagger();
    setTimeout(async () => {
      const l = await glass?.sampleLuma(winPos.x, winPos.y, cardEl);
      if (l !== null && l !== undefined) bgLuma = l;
    }, 180);
  }

  async function close() {
    if (!open) return;
    open = false;
    closedAt = Date.now();
    await Promise.all([sc.to(0.95, T.dismiss), op.to(0, T.dismiss), tx.to(tx.value, T.dismiss)]);
    if (!open) {
      glass?.hide();
      await win.hide();
      await emit('detail:state', false);
    }
  }

  function stagger() {
    const els = cardEl.querySelectorAll<HTMLElement>('.st');
    els.forEach((el, i) => {
      const s = new Spring(0, T.window);
      el.style.opacity = '0';
      const off = s.on((v) => {
        el.style.opacity = String(clamp(v, 0, 1));
        el.style.transform = `translateY(${(1 - v) * 8}px)`;
      });
      setTimeout(() => s.to(1).then(() => { off(); el.style.transform = ''; el.style.opacity = ''; }), 40 + i * 30);
    });
  }

  // ---------------- 内容高度弹簧 ----------------
  let activePane: HTMLElement | null = null;
  let firstPane = true;
  function measurePane(node: HTMLElement) {
    activePane = node;
    const ro = new ResizeObserver(() => {
      if (node !== activePane) return;
      if (firstPane) { firstPane = false; bh.set(node.offsetHeight); } else bh.to(node.offsetHeight);
    });
    ro.observe(node);
    return { destroy() { ro.disconnect(); if (activePane === node) activePane = null; } };
  }

  const cPane = springCurve(T.layout);
  function paneIn(_n: Element, p: { dir: number }) {
    return { duration: cPane.duration, css: (t: number) => { const e = cPane.easing(t); return `opacity:${Math.min(1, t * 1.7)};transform:translateX(${(1 - e) * 40 * p.dir}px)`; } };
  }
  function paneOut(_n: Element, p: { dir: number }) {
    return { duration: 200, css: (t: number, u: number) => `opacity:${t * t};transform:translateX(${-u * 30 * p.dir}px)` };
  }

  onMount(() => {
    const stopClock = watchTime(t => { if (open) now = t; });
    const offs = [
      composite({ sc, op, tx, ty }, (v) => {
        const settled = Math.abs(v.sc - 1) < 0.0008 && Math.abs(v.tx) < 0.1 && Math.abs(v.ty) < 0.1;
        cardEl.style.transform = settled ? '' : `translate(${v.tx.toFixed(2)}px, ${v.ty.toFixed(2)}px) scale(${v.sc.toFixed(4)})`;
        cardEl.style.opacity = String(clamp(v.op, 0, 1));
        syncGlass();
      }),
      bh.on((v) => {
        bodyEl.style.height = `${v}px`;
        syncGlass();
      }),
    ];
    let disposed = false;
    (async () => {
      glass = await attachGlass(26);
      if (disposed) return;
      nativeGlass = glass.native;
      if (glass.native) {
        if (frostEl) frostEl.style.cssText = 'display:none';
        glass.setTheme(dark);
      } else {
        frostCtl = createFrost((f) => {
          frost = f;
          hasFrost = !!f;
          if (frostEl) frostEl.style.cssText = frostStyle(frost, PAD, PAD, 1);
          if (open) glass?.sampleLuma(winPos.x, winPos.y, cardEl).then(l => { if (l !== null) bgLuma = l; });
        });
      }
    })();
    const u1 = listen<{ x: number; y: number; w: number; h: number }>('detail:toggle', (e) => {
      if (open) return close();
      if (Date.now() - closedAt < 350) return;
      openAt(e.payload);
    });
    const u2 = win.onFocusChanged(({ payload }) => { if (!payload && open && !pinned) close(); });
    const key = (e: KeyboardEvent) => { if (!e.defaultPrevented && e.key === 'Escape') close(); };
    const onMacResize = () => { if (isMac && open) syncGlass(); };
    window.addEventListener('keydown', key);
    if (isMac) window.addEventListener('resize', onMacResize);
    const u3 = import.meta.env.DEV ? listen<string>('debug:tab', (e) => { pinned = true; setTab(e.payload); }) : Promise.resolve(() => {});
    return () => {
      disposed = true;
      stopClock();
      offs.forEach((o) => o());
      frostCtl?.destroy();
      u1.then((f) => f()); u2.then((f) => f()); u3.then((f) => f());
      window.removeEventListener('keydown', key);
      if (isMac) window.removeEventListener('resize', onMacResize);
    };
  });

  $effect(() => {
    if (isMac && nativeGlass) glass?.setTheme(dark);
  });

  function onBackdrop(e: PointerEvent) {
    if (e.target === e.currentTarget) close();
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="theme root" class:dark class:mac-glass={isMac && nativeGlass} style={veilStyle} onpointerdown={onBackdrop}>
  <div class="card glass" class:solid={!nativeGlass && !hasFrost} bind:this={cardEl} style="left:{PAD}px;top:{PAD}px;width:{CW}px">
    <div class="frost" bind:this={frostEl}></div>
    <div class="tint"></div>
    <div class="inner">
      <div class="tabs st">
        <Segmented
          options={[['hepan', tr('合盘', settings.trad)], ['cal', tr('万年历', settings.trad)], ['ming', tr('命盘', settings.trad)]]}
          value={tab}
          onchange={setTab}
        />
      </div>
      <div class="body" bind:this={bodyEl}>
        {#if chart && xy}
          {#key tab}
            <div class="pane" use:measurePane in:paneIn={{ dir }} out:paneOut={{ dir }}>
              {#if tab === 'hepan'}
                <TabHepan {dateKey} {todayKey} {now} {chart} {xy} trad={settings.trad} {dark} onToday={() => selectDate(todayKey)} />
              {:else if tab === 'cal'}
                <TabCalendar {dateKey} {todayKey} {chart} {xy} trad={settings.trad}
                  onPick={selectDate}
                  onHepan={(k) => { selectDate(k); setTab('hepan'); }} />
              {:else}
                <TabMing {chart} {xy} profile={settings.profile} trad={settings.trad} {dark} />
              {/if}
            </div>
          {/key}
        {:else}
          <div class="pane empty sub" use:measurePane>{tr('请先在小卡片上录入生辰', settings.trad)}</div>
        {/if}
      </div>
    </div>
  </div>
</div>

<style>
  .root { position: fixed; inset: 0; }
  .card {
    position: absolute; border-radius: 28px; opacity: 0;
    box-shadow: 0 16px 44px rgba(var(--shadow), calc(var(--shadow-a) * 1.1)), inset 0 1px 0 var(--edge-in);
  }
  .inner { padding: 20px; }
  .tabs { display: grid; }
  .tabs :global(.seg) { width: 100%; }
  .body { position: relative; display: grid; margin-top: 18px; overflow: hidden; margin-left: -20px; margin-right: -20px; margin-bottom: -20px; }
  .pane { grid-area: 1 / 1; align-self: start; min-width: 0; max-height: var(--pane-limit, 750px); overflow-y: auto; padding: 0 20px 20px; }
  .pane::-webkit-scrollbar { width: 4px; }
  .pane::-webkit-scrollbar-thumb { background: var(--line); border-radius: 4px; }
  .empty { padding: 40px 20px; text-align: center; font-size: 13px; }
</style>
