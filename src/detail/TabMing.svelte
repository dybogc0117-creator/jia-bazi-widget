<script lang="ts">
  import { tenGod, eCls, ECLS, ELEM, charTip, type Chart } from '../lib/bazi';
  import { shensha, SHENSHA_TIP } from '../lib/shensha';
  import type { XiYongResult } from '../lib/xiyong';
  import { tr } from '../lib/i18n';
  import { press } from '../lib/actions';
  import { Spring, T, springCurve } from '../lib/spring';
  import { fmtTime } from '../lib/solar';
  import { settings, update, type Profile } from '../lib/settings.svelte';

  let { chart, xy, profile, trad, dark }: {
    chart: Chart; xy: XiYongResult; profile: Profile | null; trad: boolean; dark: boolean;
  } = $props();

  const P = $derived(chart.pillars);
  const ss = $derived(shensha(chart));
  const tip = $derived.by(() => {
    const { ling, di, shi, adjustment } = xy.parts;
    const blend = adjustment ? ` · 合局${adjustment > 0 ? '+' : ''}${adjustment}` : '';
    return tr(`${xy.pattern} · ${xy.score} 分\n得令 ${ling}/40 · 得地 ${di}/30 · 得势 ${shi}/30${blend}\n${xy.reason}\n点击微调喜用`, trad);
  });
  let picking = $state(false);
  let picker: HTMLDivElement;
  function choose(i: number) {
    const current = xy.xi;
    if (current.includes(i)) {
      if (current.length > 1) update({ customXi: current.filter(e => e !== i) });
    } else {
      update({ customXi: current.length === 2 ? [i] : [...current, i] });
    }
  }
  function closeOutside(e: Event) {
    if (picking && !picker.contains(e.target as Node)) picking = false;
  }
  function escape(e: KeyboardEvent) {
    if (picking && e.key === 'Escape') {
      e.preventDefault();
      picking = false;
      picker.querySelector('button')?.focus();
    }
  }
  const yNow = new Date().getFullYear();
  let dy = $derived(Math.max(0, chart.dayun.findIndex((d) => yNow >= d.sy && yNow <= d.ey)));
  let showSS = $state(false);
  const cur = $derived(chart.dayun[dy]);

  // 大运选中框
  let dyWrap: HTMLDivElement;
  let dyRing: HTMLDivElement;
  const rx = new Spring(0, { ...T.layout, restDelta: 0.1 });
  let first = true;
  $effect(() => {
    const i = dy;
    const btn = dyWrap?.querySelectorAll('button')[i] as HTMLElement | undefined;
    if (!btn) return;
    dyRing.style.width = `${btn.offsetWidth}px`;
    if (first) { rx.set(btn.offsetLeft); first = false; } else rx.to(btn.offsetLeft, T.layout);
  });
  $effect(() => rx.on((v) => (dyRing.style.transform = `translateX(${v}px)`)));

  const c = springCurve(T.window);
  function up(_n: Element, p: { delay: number }) {
    return { delay: p.delay, duration: c.duration, css: (t: number) => { const e = c.easing(t); return `opacity:${Math.min(1, t * 2)};transform:translateY(${(1 - e) * 8}px) scale(${0.94 + 0.06 * e})`; } };
  }
  const cs = springCurve(T.layout);
  function grow(n: Element) {
    const h = (n as HTMLElement).offsetHeight;
    return { duration: cs.duration, css: (t: number) => { const e = cs.easing(t); return `opacity:${t};height:${Math.max(0, e * h)}px;overflow:hidden`; } };
  }
  const birth = $derived(profile ? `${profile.gender ? '乾造' : '坤造'} · ${fmtTime(profile.solar)} 真太阳时` : '');
</script>

<svelte:window onpointerdown={closeOutside} onfocusin={closeOutside} onblur={() => (picking = false)} onkeydowncapture={escape} />

<div class="ming">
  <div class="head st">
    <div class="title">{tr('我的命盘', trad)}</div>
    <div class="picker" bind:this={picker}>
      <button class="pill small" use:press={{ depth: 0.97 }} title={tip} aria-expanded={picking} onclick={() => (picking = !picking)}>
        <span class="hz">{chart.dayMaster}</span>日主 · {tr(xy.strength, trad)} · 喜{#each xy.xi as e}<span class="hz {ECLS[e]}">{ELEM[e]}</span>{/each}
        <span class="arr sub" class:open={picking}>▾</span>
      </button>
      {#if picking}
        <div class="choices small" in:up={{ delay: 0 }}>
          <div class="choice-head sub">
            <span>{tr(settings.customXi ? '手动喜用' : '自动喜用', trad)}</span>
            <span>{tr('选一至两项', trad)}</span>
          </div>
          <div class="elements">
            {#each ELEM as el, i}
              <button class="hz {ECLS[i]}" use:press aria-pressed={xy.xi.includes(i)} onclick={() => choose(i)}>{el}</button>
            {/each}
          </div>
          <button class="reset" use:press onclick={() => { update({ customXi: null }); picking = false; }}>{tr('恢复自动', trad)}</button>
        </div>
      {/if}
    </div>
    <div class="birth sub small">{tr(birth, trad)}</div>
  </div>

  <div class="tb st">
    <div></div>
    {#each ['年柱', '月柱', '日柱', '时柱'] as t}<div class="sub small">{tr(t, trad)}</div>{/each}
    <div class="lab">{tr('十神', trad)}</div>
    {#each P as p}<div class="small">{tr(p.god, trad)}</div>{/each}
    <div></div>
    {#each P as p}<div><span class="hz big {eCls(p.g)}" class:glow={dark} title={tr(charTip(p.g, chart.dayMaster), trad)}>{p.g}</span></div>{/each}
    <div></div>
    {#each P as p}<div class="zr"><span class="hz big {eCls(p.z)}" class:glow={dark} title={tr(charTip(p.z, chart.dayMaster), trad)}>{p.z}</span></div>{/each}
    <div class="line"></div>
    <div class="lab">{tr('藏干', trad)}</div>
    {#each P as p}
      <div class="small hide">{#each p.hide as g, k}<div><span class="hz {eCls(g)}">{g}</span> <span class="sub">{tr(p.hideGod[k], trad)}</span></div>{/each}</div>
    {/each}
    <div class="line"></div>
    <div class="lab">{tr('纳音', trad)}</div>{#each P as p}<div class="small">{tr(p.nayin, trad)}</div>{/each}
    <div class="lab">{tr('地势', trad)}</div>{#each P as p}<div class="small">{tr(p.dishi, trad)}</div>{/each}
    <div class="lab">{tr('自坐', trad)}</div>{#each P as p}<div class="small">{tr(p.zizuo, trad)}</div>{/each}
    <div class="lab">{tr('空亡', trad)}</div>{#each P as p}<div class="small">{p.xunkong}</div>{/each}
    <div class="line"></div>
    <button class="sstog sub small" use:press={{ depth: 0.97 }} aria-expanded={showSS} onclick={() => (showSS = !showSS)}>
      {tr('神煞', trad)} <span class="arr" class:open={showSS}>▾</span>
    </button>
    {#if showSS}
      <div class="ssrow" transition:grow>
        <div></div>
        {#each ss as list}
          <div class="small sslist">{#each list as s}<div title={tr(SHENSHA_TIP[s], trad)}>{tr(s, trad)}</div>{/each}</div>
        {/each}
      </div>
    {/if}
  </div>

  <div class="dy st">
    <div class="dyh"><span class="t2">{tr('大运', trad)}</span><span class="sub small">{tr(chart.qiyun, trad)}</span></div>
    <div class="dyg" bind:this={dyWrap} style="grid-template-columns:repeat({chart.dayun.length},minmax(0,1fr))">
      <div class="dyring" bind:this={dyRing}></div>
      {#each chart.dayun as d, k}
        <button class="dyc" use:press={{ depth: 0.94 }} onclick={() => (dy = k)}>
          <div class="sub small">{d.sa}{tr('岁', trad)}</div>
          <div class="hz dz {eCls(d.gz[0])}">{d.gz[0]}</div>
          <div class="hz dz {eCls(d.gz[1])}">{d.gz[1]}</div>
          <div class="sub yr">{d.sy}</div>
          {#if yNow >= d.sy && yNow <= d.ey}<span class="now"></span>{/if}
        </button>
      {/each}
    </div>
    <div class="sub small lnh">{cur.gz}{tr('运', trad)} · {cur.sy}–{cur.ey} · {tr(tenGod(chart.dayMaster, cur.gz[0]) + '运', trad)}　{tr('流年', trad)}</div>
    {#key dy}
      <div class="ln">
        {#each cur.ln as l, i}
          <div class="lc" class:cur={l.y === yNow} in:up={{ delay: i * 22 }}>
            <div class="small ly">{l.y}</div>
            <div><span class="hz {eCls(l.gz[0])}">{l.gz[0]}</span><span class="hz {eCls(l.gz[1])}">{l.gz[1]}</span></div>
          </div>
        {/each}
      </div>
    {/key}
  </div>
</div>

<style>
  .small { font-size: 12px; }
  .head { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 4px; position: relative; z-index: 2; }
  .title { font-size: 15px; font-weight: 600; }
  .birth { grid-column: 1 / -1; }
  .picker { position: relative; }
  .pill { padding: 4px 10px; border-radius: 999px; background: var(--tint); }
  .pill .arr { margin-left: 3px; }
  .choices {
    position: absolute; right: 0; top: calc(100% + 6px); padding: 12px; border-radius: 16px;
    background: color-mix(in srgb, var(--glass-solid) 26%, #f8f9fc);
    backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);
    border: 1px solid var(--edge); box-shadow: 0 6px 20px rgba(var(--shadow), var(--shadow-a));
    transform-origin: top right;
  }
  :global(.dark) .choices { background: color-mix(in srgb, var(--glass-solid) 26%, #161820); }
  .choice-head, .elements { display: flex; justify-content: space-between; gap: 5px; }
  .elements { margin: 10px 0; }
  .elements button { width: 31px; height: 31px; border-radius: 50%; font-size: 16px; }
  .elements button:hover { background: var(--tint); }
  .elements button[aria-pressed=true] { background: color-mix(in srgb, currentColor 12%, transparent); box-shadow: inset 0 0 0 1px currentColor; }
  .reset { display: block; margin: auto; color: var(--acc); }
  .tb { display: grid; grid-template-columns: 34px repeat(4, 1fr); row-gap: 6px; text-align: center; align-items: center; margin-top: 18px; }
  .lab { font-size: 12px; color: var(--sub); text-align: left; align-self: start; padding-top: 1px; }
  .big { display: inline-block; font-size: 30px; line-height: 1.15; }
  .zr { margin-top: -6px; }
  .line { grid-column: 1 / -1; border-top: 1px solid var(--line); margin: 2px 0; }
  .hide { display: grid; gap: 2px; }
  .sstog { grid-column: 1 / -1; text-align: left; display: flex; gap: 4px; align-items: center; width: fit-content; }
  .arr { display: inline-block; transition: transform .3s cubic-bezier(.3, 1.4, .5, 1); }
  .arr.open { transform: rotate(180deg); }
  .ssrow { grid-column: 1 / -1; display: grid; grid-template-columns: 34px repeat(4, 1fr); text-align: center; }
  .sslist { display: grid; gap: 2px; align-content: start; }
  .dy { margin-top: 18px; }
  .dyh { display: flex; justify-content: space-between; align-items: baseline; }
  .t2 { font-size: 13px; font-weight: 600; }
  .dyg { position: relative; display: grid; margin-top: 8px; }
  .dyring { position: absolute; top: 0; bottom: 0; left: 0; border-radius: 12px; background: var(--tint); box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--ink) 22%, transparent); transition: none; }
  .dyc { position: relative; z-index: 1; padding: 7px 0; text-align: center; }
  .dz { font-size: 17px; line-height: 1.15; }
  .yr { margin-top: 1px; font-size: 10.5px; letter-spacing: -.2px; font-variant-numeric: tabular-nums; }
  .now { position: absolute; top: 4px; right: 4px; width: 5px; height: 5px; border-radius: 50%; background: var(--acc); }
  .lnh { margin: 12px 0 6px; }
  .ln { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; }
  .lc { padding: 6px 0; text-align: center; border-radius: 10px; background: var(--tint); }
  .lc .hz { font-size: 14px; }
  .lc.cur { background: color-mix(in srgb, var(--acc) 18%, transparent); }
  .lc.cur .ly { color: var(--acc); font-weight: 600; }
  .ly { color: var(--sub); }
</style>
