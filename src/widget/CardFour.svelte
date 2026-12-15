<script lang="ts">
  import Cell from '../components/Cell.svelte';
  import { springCurve, T } from '../lib/spring';
  import { tr } from '../lib/i18n';
  import type { Pillar, RelResult, Level } from '../lib/bazi';

  let { tp, rel, me, level, god, keyRel, lunar, line, lit, trad, dark }: {
    tp: Pillar[]; rel: RelResult | null; me: string; level: Level; god: string; keyRel: string;
    lunar: string; line: boolean; lit: boolean; trad: boolean; dark: boolean;
  } = $props();

  const c = springCurve(T.layout);
  function slide(_n: Element) {
    return { duration: c.duration, css: (t: number) => { const e = c.easing(t); return `opacity:${t};transform:translateY(${(1 - e) * -6}px)`; } };
  }
</script>

<div class="four">
  <div class="grid">
    {#each tp as p, i}
      <Cell c={p[0]} k={'t-g-' + i} {rel} {me} {lit} {trad} glow={dark} delay={i * 45} />
    {/each}
    {#each tp as p, i}
      <Cell c={p[1]} k={'t-z-' + i} {rel} {me} {lit} {trad} glow={dark} delay={i * 45 + 25} />
    {/each}
  </div>
  {#if line}
    <div class="line" transition:slide>
      <span class="dot" style="background:{level.c};box-shadow:0 0 8px {level.c}"></span>
      <span class="txt">{tr(`${level.w} · ${god}日${keyRel ? ' · ' + keyRel : ''}`, trad)}</span>
      <span class="lunar sub">{tr(lunar, trad)}</span>
    </div>
  {/if}
</div>

<style>
  .four { padding: 18px 26px 18px; white-space: nowrap; }
  .grid { display: grid; grid-template-columns: repeat(4, auto); column-gap: 20px; row-gap: 2px; justify-items: center; }
  .line {
    display: flex; align-items: center; gap: 8px; margin-top: 12px; padding-top: 11px;
    border-top: 1px solid var(--line); font-size: 12px;
  }
  .dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }
  .txt { font-weight: 500; }
  .lunar { margin-left: auto; padding-left: 14px; }
</style>
