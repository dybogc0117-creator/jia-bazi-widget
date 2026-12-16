<script lang="ts">
  import { pillarsForDay, dayInfo, hourPillars, hourIndex, chartPairs, ratePillar, tenGod, summarize, eCls, charTip, LEVELS, type Chart } from '../lib/bazi';
  import type { XiYongResult } from '../lib/xiyong';
  import { settings, update } from '../lib/settings.svelte';
  import { springCurve, T } from '../lib/spring';
  import { tr } from '../lib/i18n';
  import { springTo, press } from '../lib/actions';

  let { dateKey, todayKey, now, chart, xy, trad, dark, onToday }: {
    dateKey: string; todayKey: string; now: Date; chart: Chart; xy: XiYongResult; trad: boolean; dark: boolean; onToday: () => void;
  } = $props();

  const isToday = $derived(dateKey === todayKey);
  const info = $derived(dayInfo(dateKey));
  const tp = $derived(pillarsForDay(dateKey, now));
  const up = $derived(chartPairs(chart));
  const sum = $derived(summarize(tp, chart, xy, settings.extRel));
  const curHour = $derived(hourIndex(now.getHours()));
  const hours = $derived(
    hourPillars(info.dg[0]).map((p) => {
      const { rel, level } = ratePillar(p, chart, xy, settings.extRel);
      return { p, L: level, names: rel.list.map((x) => x.name).join(' ') };
    }),
  );
  const WK = '日一二三四五六';

  const curve = springCurve(T.hover);
  function chipIn(_node: Element) {
    return { duration: curve.duration, css: (t: number) => `opacity:${t};transform:scale(${0.9 + 0.1 * curve.easing(t)})` };
  }
  let hovered = $state('');
  const hl = $derived(sum.rel.list.find(r => r.name === hovered)?.keys);
  const hs = (k: string) => (hl ? (hl.includes(k) ? { scale: 1.12, opacity: 1 } : { scale: 1, opacity: 0.16 }) : { scale: 1, opacity: 1 });
</script>

<div class="hp">
  <div class="head st">
    <div>
      <div class="date">{info.m}月{info.d}日 周{WK[info.w]}</div>
      <div class="sub small">{tr(`农历${info.lm}${info.ld} · ${tp[3][1]}时${info.jq ? ' · ' + info.jq : ''}`, trad)}</div>
    </div>
    <span class="lvl" title={tr(sum.level.tip, trad)}
      style="width:34px;height:34px;font-size:16px;background:color-mix(in srgb,{sum.level.c} 18%,transparent);color:{sum.level.c}">{tr(sum.level.w, trad)}</span>
  </div>

  <div class="board st">
    <div></div>
    {#each ['年', '月', '日', '时'] as t}<div class="sub small">{tr(t, trad)}</div>{/each}
    <div></div>
    {#each tp as p}<div class="sub small">{tr(tenGod(chart.dayMaster, p[0]), trad)}</div>{/each}
    <div class="lab sub small">{tr('流', trad)}</div>
    {#each tp as p, i}<div><span class="hz big {eCls(p[0])}" class:glow={dark} use:springTo={hs('t-g-' + i)} title={tr(charTip(p[0], chart.dayMaster), trad)}>{p[0]}</span></div>{/each}
    {#each tp as p, i}<div><span class="hz big {eCls(p[1])}" class:glow={dark} use:springTo={hs('t-z-' + i)} title={tr(charTip(p[1], chart.dayMaster), trad)}>{p[1]}</span></div>{/each}
    <div class="divider"></div>
    <div class="lab sub small">{tr('命', trad)}</div>
    {#each up as p, i}<div><span class="hz big {eCls(p[0])}" class:glow={dark} use:springTo={hs('u-g-' + i)}>{p[0]}</span></div>{/each}
    {#each up as p, i}<div><span class="hz big {eCls(p[1])}" class:glow={dark} use:springTo={hs('u-z-' + i)}>{p[1]}</span></div>{/each}
    <div></div>
    {#each chart.pillars as p}<div class="sub small">{tr(p.god, trad)}</div>{/each}
  </div>

  <div class="chips st">
    {#each sum.rel.list as r (r.name)}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <span class="chip {r.type === '合' ? 'he' : r.type === '冲' ? 'ch' : 'xh'}" use:press={{ depth: 0.96 }} in:chipIn
        onpointerenter={() => (hovered = r.name)} onpointerleave={() => (hovered = '')}>
        {tr(r.name, trad)}{r.day ? tr(' · 日支', trad) : ''}
      </span>
    {:else}
      <span class="sub small">{tr('与命盘无明显合冲', trad)}</span>
    {/each}
    <button class="toggle sub" use:press aria-pressed={settings.extRel}
      onclick={() => { hovered = ''; update({ extRel: !settings.extRel }); }}>
      {tr(settings.extRel ? '收起刑害' : '+ 刑害三合', trad)}
    </button>
  </div>

  <p class="sent st">{tr(sum.sentence, trad)}</p>

  <div class="st">
    <div class="sub small" style="margin-bottom:6px">{tr(isToday ? '今日时辰' : '当日时辰', trad)}</div>
    <div class="hours">
      {#each hours as h, k}
        <div class="hr" class:cur={isToday && k === curHour} title={tr(`${h.p.join('')}时 · ${h.L.w}${h.names ? ' · ' + h.names : ''}`, trad)}>
          <div class="hz hc">{h.p[1]}</div>
          <div class="dot" style="background:{h.L === LEVELS[1] ? 'var(--line)' : h.L.c}"></div>
        </div>
      {/each}
    </div>
  </div>

  <div class="yj st">
    <div><span style="color:#2fb36a">宜</span><span>{tr(info.yi.join('　'), trad)}</span></div>
    <div class="sub"><span>忌</span><span>{tr(info.ji.join('　'), trad)}</span></div>
  </div>

  {#if !isToday}
    <button class="back" use:press onclick={onToday}>← {tr('回到今天', trad)}</button>
  {/if}
</div>

<style>
  .small { font-size: 12px; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; }
  .date { font-size: 15px; font-weight: 600; margin-bottom: 2px; }
  .board { display: grid; grid-template-columns: 28px repeat(4, 1fr); row-gap: 2px; text-align: center; align-items: center; margin-top: 18px; }
  .lab { grid-row: span 2; align-self: center; }
  .big { display: inline-block; font-size: 30px; line-height: 1.2; }
  .divider { grid-column: 1 / -1; border-top: 1px dashed var(--line); margin: 8px 0; }
  .chips { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 16px; }
  .toggle { padding: 3px 9px; border-radius: 999px; font-size: 12px; box-shadow: inset 0 0 0 1px var(--line); }
  .toggle:hover { background: var(--tint); color: var(--ink); }
  .sent { font-size: 13px; line-height: 1.7; margin: 12px 0 0; }
  .st + .st { margin-top: 14px; }
  .hours { display: grid; grid-template-columns: repeat(12, 1fr); gap: 2px; text-align: center; }
  .hr { padding: 6px 0; border-radius: 9px; }
  .hr.cur { background: var(--tint); }
  .hc { font-size: 13px; font-weight: 400; color: var(--sub); }
  .hr.cur .hc { color: var(--ink); font-weight: 700; }
  .dot { width: 6px; height: 6px; border-radius: 50%; margin: 5px auto 0; }
  .yj { border-top: 1px solid var(--line); padding-top: 12px; font-size: 12px; display: grid; gap: 6px; }
  .yj > div { display: flex; gap: 10px; }
  .back { margin-top: 12px; font-size: 12px; color: var(--acc); }
</style>
