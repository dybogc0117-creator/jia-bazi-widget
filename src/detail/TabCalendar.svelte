<script lang="ts">
  import { monthDays, dayInfo, ratePillar, tenGod, eCls, LEVELS, type Chart, type DayInfo } from '../lib/bazi';
  import type { XiYongResult } from '../lib/xiyong';
  import { settings } from '../lib/settings.svelte';
  import { tr } from '../lib/i18n';
  import { press } from '../lib/actions';
  import { Spring, T, composite, springCurve, rubber, clamp } from '../lib/spring';
  import Segmented from '../components/Segmented.svelte';

  let { dateKey, todayKey, chart, xy, trad, onPick, onHepan }: {
    dateKey: string; todayKey: string; chart: Chart; xy: XiYongResult; trad: boolean;
    onPick: (k: string) => void; onHepan: (k: string) => void;
  } = $props();

  const pad = (n: number) => String(n).padStart(2, '0');
  let ym = $derived.by(() => {
    const [y, m] = dateKey.split('-').map(Number);
    return { y, m };
  });
  let sub = $state('gz');
  const days = $derived(monthDays(ym.y, ym.m));
  const off = $derived((days[0].w + 6) % 7);
  const inMonth = $derived(dateKey.startsWith(`${ym.y}-${pad(ym.m)}`));
  const sel = $derived<DayInfo>(inMonth ? dayInfo(dateKey) : days[0]);
  const WK = '日一二三四五六';

  const ratings = $derived(days.map(({ dg }) => {
    const { level, key } = ratePillar([dg[0], dg[1]], chart, xy, settings.extRel);
    return { L: level, key };
  }));
  const selLv = $derived(ratings[sel.d - 1]);
  const jqs = $derived(days.filter((d) => d.jq).map((d) => `${d.jq} ${d.m}/${d.d}`).join(' · '));

  // ---------------- 翻月：拖动 / 滚轮 / 按钮 ----------------
  let wrapEl: HTMLDivElement;
  let gridEl: HTMLDivElement;
  const gx = new Spring(0, { ...T.layout, restDelta: 0.2 });
  const addMonth = (d: number) => {
    const t = ym.y * 12 + ym.m - 1 + d;
    return { y: Math.floor(t / 12), m: (t % 12) + 1 };
  };
  const canGo = (d: number) => { const n = addMonth(d); return n.y >= 1901 && n.y <= 2099; };

  let shifting = false;
  async function shift(d: number, v = 0) {
    if (!canGo(d) || shifting) return;
    shifting = true;
    const w = wrapEl.offsetWidth;
    await gx.to(-d * w * 0.5, { stiffness: 520, damping: 46, restDelta: 4 }, v);
    ym = addMonth(d);
    ringJump = true;
    gx.set(d * w * 0.4);
    shifting = false;
    await gx.to(0, T.layout);
  }

  let drag: { x: number; t: number; v: number; moved: boolean } | null = null;
  let suppress = false;
  function pDown(e: PointerEvent) {
    if (e.button !== 0) return;
    drag = { x: e.clientX, t: performance.now(), v: 0, moved: false };
  }
  function pMove(e: PointerEvent) {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) > 6) {
      drag.moved = true;
      wrapEl.setPointerCapture(e.pointerId);
    }
    if (!drag.moved) return;
    const t = performance.now();
    drag.v = drag.v * 0.6 + ((dx - (gx.target)) / Math.max(8, t - drag.t)) * 1000 * 0.4;
    drag.t = t;
    // 到达年份边界时有橡皮筋阻力
    const lim = wrapEl.offsetWidth;
    const min = canGo(1) ? -lim : 0, max = canGo(-1) ? lim : 0;
    const x = rubber(dx, min, max, 0.5, 60);
    gx.set(x);
    gx.target = x;
  }
  function pUp() {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!d.moved) return;
    suppress = true;
    setTimeout(() => (suppress = false), 0);
    const x = gx.value, w = wrapEl.offsetWidth;
    if ((x < -w * 0.18 || d.v < -550) && canGo(1)) shift(1, d.v);
    else if ((x > w * 0.18 || d.v > 550) && canGo(-1)) shift(-1, d.v);
    else gx.to(0, T.release, d.v);
  }
  let wheelAcc = 0, wheelLock = 0;
  function onWheel(e: WheelEvent) {
    e.preventDefault();
    if (performance.now() < wheelLock) return;
    wheelAcc += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(wheelAcc) > 50) {
      shift(wheelAcc > 0 ? 1 : -1);
      wheelAcc = 0;
      wheelLock = performance.now() + 380;
    }
  }

  // ---------------- 选中框：弹簧滑动 ----------------
  let ringEl: HTMLDivElement;
  const rx = new Spring(0, { ...T.layout, restDelta: 0.1 });
  const ry = new Spring(0, { ...T.layout, restDelta: 0.1 });
  const ro = new Spring(0, T.hover);
  let ringJump = true;
  const CELL_H = 46, GAP = 2;

  $effect(() => {
    const idx = off + sel.d - 1;
    const show = inMonth;
    const w = gridEl?.offsetWidth ?? 320;
    const cw = (w - GAP * 6) / 7;
    const x = (idx % 7) * (cw + GAP), y = Math.floor(idx / 7) * (CELL_H + GAP);
    if (ringEl) ringEl.style.width = `${cw}px`;
    if (ringJump) { rx.set(x); ry.set(y); ringJump = false; }
    else { rx.to(x, T.layout); ry.to(y, T.layout); }
    ro.to(show ? 1 : 0, T.hover);
  });

  $effect(() => {
    const offs = [
      gx.on((v) => {
        gridEl.style.transform = `translateX(${v}px)`;
        gridEl.style.opacity = String(1 - clamp(Math.abs(v) / (wrapEl.offsetWidth || 320), 0, 0.7));
      }),
      composite({ rx, ry, ro }, (v) => {
        ringEl.style.transform = `translate(${v.rx}px, ${v.ry}px)`;
        ringEl.style.opacity = String(v.ro);
      }),
    ];
    return () => offs.forEach((o) => o());
  });

  function pick(k: string) {
    if (suppress) return;
    onPick(k);
  }
  function goToday() {
    const [y, m] = todayKey.split('-').map(Number);
    if (y !== ym.y || m !== ym.m) { ym = { y, m }; ringJump = true; }
    onPick(todayKey);
  }

  const cFade = springCurve(T.gentle);
  function fadeIn(_n: Element) {
    return { duration: Math.min(cFade.duration, 380), css: (t: number) => `opacity:${t}` };
  }
</script>

<div class="cal">
  <div class="head st">
    <div>
      <div class="title">{ym.y}年{ym.m}月</div>
      <div class="sub small">{sel.yg}年 · {sel.mg}月</div>
    </div>
    <div class="ctl">
      <div class="nav">
        <button class="ib" use:press onclick={() => shift(-1)} disabled={!canGo(-1)}>‹</button>
        <button class="today sub" use:press onclick={goToday}>今</button>
        <button class="ib" use:press onclick={() => shift(1)} disabled={!canGo(1)}>›</button>
      </div>
      <Segmented small options={[['gz', '干支'], ['lunar', tr('农历', trad)]]} value={sub} onchange={(v) => (sub = v)} />
    </div>
  </div>

  <div class="wk sub st">{#each '一二三四五六日' as t}<div>{t}</div>{/each}</div>

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="wrap st" bind:this={wrapEl} onpointerdown={pDown} onpointermove={pMove} onpointerup={pUp} onpointercancel={pUp} onwheel={onWheel}>
    <div class="grid" bind:this={gridEl}>
      <div class="ring" bind:this={ringEl}></div>
      {#each Array(off) as _}<div></div>{/each}
      {#each days as d (d.key)}
        {@const lv = ratings[d.d - 1].L}
        <button class="cell" class:today={d.key === todayKey} title={tr(lv.w + ' · ' + lv.tip, trad)} onclick={() => pick(d.key)}>
          <span class="num">{d.d}</span>
          <span class="hz sb" class:jq={!!d.jq}>{d.jq ? tr(d.jq, trad) : sub === 'gz' ? d.dg : tr(d.ld === '初一' ? d.lm : d.ld, trad)}</span>
          {#if lv !== LEVELS[1]}<span class="dot" style="background:{lv.c}"></span>{/if}
        </button>
      {/each}
    </div>
  </div>

  {#key sel.key}
    <div class="dc st" in:fadeIn>
      <div class="dch">
        <div>
          <div class="dt">{sel.m}月{sel.d}日 周{WK[sel.w]}</div>
          <div class="sub small">{tr(`农历${sel.lm}${sel.ld}${sel.jq ? ' · ' + sel.jq : ''}`, trad)}</div>
        </div>
        <span class="lvl" title={tr(selLv.L.tip, trad)}
          style="width:28px;height:28px;font-size:14px;background:color-mix(in srgb,{selLv.L.c} 18%,transparent);color:{selLv.L.c}">{tr(selLv.L.w, trad)}</span>
      </div>
      <div class="gzrow">
        {#each [sel.yg, sel.mg, sel.dg] as g, k}
          <span class="gz"><span class="hz {eCls(g[0])}">{g[0]}</span><span class="hz {eCls(g[1])}">{g[1]}</span><span class="sub small u">{tr('年月日'[k], trad)}</span></span>
        {/each}
        <span class="small god">{tr(tenGod(chart.dayMaster, sel.dg[0]) + '日', trad)}{#if selLv.key}<span class="sub"> · {tr(selLv.key, trad)}</span>{/if}</span>
      </div>
      <div class="sub small yj"><span style="color:#2fb36a">宜</span> {tr(sel.yi.join(' '), trad)}　<span>忌</span> {tr(sel.ji.join(' '), trad)}</div>
      <button class="go" use:press onclick={() => onHepan(sel.key)}>{tr('与我合盘', trad)} →</button>
    </div>
  {/key}

  <div class="sub small foot st">{tr('本月节气', trad)}　{tr(jqs || '—', trad)}</div>
</div>

<style>
  .small { font-size: 12px; }
  .head { display: flex; justify-content: space-between; align-items: center; }
  .title { font-size: 15px; font-weight: 600; margin-bottom: 2px; }
  .ctl { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
  .nav { display: flex; align-items: center; gap: 2px; }
  .ib { width: 26px; height: 26px; border-radius: 50%; color: var(--sub); font-size: 16px; line-height: 1; }
  .ib:hover, .today:hover { background: var(--tint); }
  .ib:disabled { opacity: .3; pointer-events: none; }
  .today { font-size: 12px; padding: 3px 8px; border-radius: 999px; }
  .wk { display: grid; grid-template-columns: repeat(7, 1fr); text-align: center; font-size: 12px; margin-top: 16px; margin-bottom: 4px; }
  .wrap { touch-action: none; overflow: visible; }
  .grid { position: relative; display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; will-change: transform; }
  .ring {
    position: absolute; left: 0; top: 0; height: 46px; border-radius: 12px; pointer-events: none; z-index: 1;
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--ink) 34%, transparent); transition: none;
  }
  .cell { position: relative; height: 46px; border-radius: 12px; display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .cell:hover { background: var(--tint); }
  .cell.today { background: color-mix(in srgb, var(--acc) 18%, transparent); }
  .num { font-size: 15px; line-height: 1; font-variant-numeric: tabular-nums; }
  .cell.today .num { color: var(--acc); font-weight: 700; }
  .sb { font-size: 12px; line-height: 1; margin-top: 4px; font-weight: 400; color: var(--sub); }
  .sb.jq { color: var(--acc); font-weight: 700; }
  .dot { position: absolute; top: 6px; right: 6px; width: 5px; height: 5px; border-radius: 50%; }
  .dc { margin-top: 14px; border-radius: 16px; padding: 14px; background: var(--tint); }
  .dch { display: flex; justify-content: space-between; align-items: flex-start; }
  .dt { font-size: 13px; font-weight: 600; margin-bottom: 2px; }
  .gzrow { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; margin-top: 10px; white-space: nowrap; }
  .gz .hz { font-size: 20px; }
  .u { margin-left: 2px; }
  .god { margin-left: auto; }
  .yj { margin-top: 10px; line-height: 1.6; }
  .go { margin-top: 8px; font-size: 12px; color: var(--acc); }
  .foot { text-align: center; margin-top: 12px; }
</style>
